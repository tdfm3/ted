import { describe, expect, it } from 'vitest';
import { locateTables } from '../../src/document/locate';
import type { ExistingOrigin } from '../../src/document/origin';
import { relocate } from '../../src/document/relocate';
import { originAfterWriteBack, planInsert, planWriteBack } from '../../src/document/writeBack';
import type { Table } from '../../src/table/table';

const TABLE = ['| a | b |', '| --- | --- |', '| 1 | 2 |'].join('\n');

/** 表のテキストから表を取る（origin.table の組み立て用） */
function parseTable(tableText: string): Table {
  const t = locateTables(tableText)[0]!;
  return t.table;
}

function originOf(text: string, index = 0): ExistingOrigin {
  const t = locateTables(text)[index]!;
  return {
    kind: 'existing',
    startLine: t.startLine,
    endLine: t.endLine,
    raw: t.raw,
    table: t.table,
  };
}

/** 計画を文書へ適用する（host の WorkspaceEdit 相当） */
function apply(text: string, plan: { start: number; end: number; text: string }): string {
  return text.slice(0, plan.start) + plan.text + text.slice(plan.end);
}

describe('planWriteBack（既存の表の書き戻し）', () => {
  it('1 セルの変更は表の中の最小範囲だけを置き換える', () => {
    const text = ['# 見出し', '', TABLE, '', '後書き'].join('\n');
    const next = ['| a | b |', '| --- | --- |', '| 1 | X |'].join('\n');
    const plan = planWriteBack(text, originOf(text), next, '\n');
    expect(plan.kind).toBe('edit');
    if (plan.kind !== 'edit') return;
    expect(plan.text).toBe('X');
    expect(apply(text, plan)).toBe(['# 見出し', '', ...next.split('\n'), '', '後書き'].join('\n'));
    expect(plan.newStartLine).toBe(2);
    expect(plan.newEndLine).toBe(4);
  });

  it('CRLF 文書では CRLF で書き戻す', () => {
    const text = ['# 見出し', '', ...TABLE.split('\n'), '', '後書き'].join('\r\n');
    const next = ['| a | b |', '| --- | --- |', '| 1 | 2 |', '| 3 | 4 |'].join('\n');
    const plan = planWriteBack(text, originOf(text), next, '\r\n');
    expect(plan.kind).toBe('edit');
    if (plan.kind !== 'edit') return;
    const applied = apply(text, plan);
    expect(applied).toContain('| 3 | 4 |');
    expect(applied.includes('| 1 | 2 |\n| 3 | 4 |')).toBe(false);
    expect(applied.includes('| 1 | 2 |\r\n| 3 | 4 |')).toBe(true);
    expect(locateTables(applied)[0]!.table.rows.length).toBe(3);
  });

  it('内容が同じなら noop（文書は触らない）', () => {
    const text = ['# 見出し', '', TABLE, '', '後書き'].join('\n');
    const plan = planWriteBack(text, originOf(text), TABLE, '\n');
    expect(plan.kind).toBe('noop');
    if (plan.kind !== 'noop') return;
    expect(plan.newStartLine).toBe(2);
    expect(plan.newEndLine).toBe(4);
  });

  it('表の直後が非空行なら空行を補う（次の段落を飲み込ませない）', () => {
    const text = [TABLE, '後書き'].join('\n');
    const next = ['| a | b |', '| --- | --- |', '| 1 | X |'].join('\n');
    const plan = planWriteBack(text, originOf(text), next, '\n');
    expect(plan.kind).toBe('edit');
    if (plan.kind !== 'edit') return;
    expect(apply(text, plan)).toBe([...next.split('\n'), '', '後書き'].join('\n'));
  });

  it('表が文書の末尾なら空行を足さない', () => {
    const text = TABLE;
    const next = ['| a | b |', '| --- | --- |', '| 1 | X |'].join('\n');
    const plan = planWriteBack(text, originOf(text), next, '\n');
    if (plan.kind !== 'edit') throw new Error('edit のはず');
    expect(apply(text, plan)).toBe(next);
  });

  it('再照合できなければ stale', () => {
    const text = ['# 見出し', '', TABLE].join('\n');
    const origin = originOf(text);
    expect(planWriteBack('別の文書', origin, TABLE, '\n').kind).toBe('stale');
  });

  it('書き戻した後の位置（newStartLine / newEndLine）で次も再照合できる', () => {
    const text = ['# 見出し', '', TABLE, '', '後書き'].join('\n');
    const next = ['| a | b |', '| --- | --- |', '| 1 | X |', '| 3 | 4 |'].join('\n');
    const plan = planWriteBack(text, originOf(text), next, '\n');
    if (plan.kind !== 'edit') throw new Error('edit のはず');
    const applied = apply(text, plan);
    const again: ExistingOrigin = {
      kind: 'existing',
      startLine: plan.newStartLine,
      endLine: plan.newEndLine,
      raw: plan.raw,
      table: parseTable(next),
    };
    expect(relocate(applied, again)).not.toBeNull();
  });
});

describe('planInsert（新しい表の挿入）', () => {
  const NEW = ['|  |', '| --- |'].join('\n');

  it('空行に置くとその行を表に置き換える（直前が見出し等なら空行を残す）', () => {
    const text = ['# 見出し', '', '後書き'].join('\n');
    const plan = planInsert(text, 1, NEW, '\n');
    expect(apply(text, plan)).toBe(['# 見出し', '', '|  |', '| --- |', '', '後書き'].join('\n'));
    expect(plan.newStartLine).toBe(2);
    expect(plan.newEndLine).toBe(3);
  });

  it('前後が空行なら余計な空行を足さない', () => {
    const text = ['段落A', '', '', '段落B'].join('\n');
    const plan = planInsert(text, 2, NEW, '\n');
    expect(apply(text, plan)).toBe(['段落A', '', '|  |', '| --- |', '', '段落B'].join('\n'));
    expect(plan.newStartLine).toBe(2);
    expect(plan.newEndLine).toBe(3);
  });

  it('非空行では次の行へ入れ、前後に空行を補う', () => {
    const text = ['段落です', '後書き'].join('\n');
    const plan = planInsert(text, 0, NEW, '\n');
    expect(apply(text, plan)).toBe(['段落です', '', '|  |', '| --- |', '', '後書き'].join('\n'));
    expect(plan.newStartLine).toBe(2);
    expect(plan.newEndLine).toBe(3);
  });

  it('文末（改行なし）へ入れると末尾に改行を足す', () => {
    const text = '段落です';
    const plan = planInsert(text, 0, NEW, '\n');
    expect(apply(text, plan)).toBe('段落です\n\n|  |\n| --- |\n');
  });

  it('空の文書へ入れる', () => {
    const plan = planInsert('', 0, NEW, '\n');
    expect(apply('', plan)).toBe('|  |\n| --- |\n');
    expect(plan.newStartLine).toBe(0);
  });

  it('直前が非空行の空行に置くと表の前に空行を残す', () => {
    const text = ['段落です', '', '後書き'].join('\n');
    const plan = planInsert(text, 1, NEW, '\n');
    expect(apply(text, plan)).toBe(['段落です', '', '|  |', '| --- |', '', '後書き'].join('\n'));
    expect(plan.newStartLine).toBe(2);
  });

  it('CRLF 文書では CRLF で挿入する', () => {
    const text = ['段落です', '後書き'].join('\r\n');
    const plan = planInsert(text, 0, NEW, '\r\n');
    expect(apply(text, plan)).toBe(['段落です', '', '|  |', '| --- |', '', '後書き'].join('\r\n'));
  });

  it('挿入した表は locateTables で見つかる', () => {
    const text = ['段落です', '後書き'].join('\n');
    const plan = planInsert(text, 0, NEW, '\n');
    const applied = apply(text, plan);
    const found = locateTables(applied)[0]!;
    expect(found.startLine).toBe(plan.newStartLine);
    expect(found.endLine).toBe(plan.newEndLine);
  });
});

describe('originAfterWriteBack（書き戻したあとの出どころ）', () => {
  it('edit の計画からは、新しい位置と元のテキストと、書き戻した表で作る', () => {
    const text = ['# 見出し', '', TABLE, '', '後書き'].join('\n');
    const next = ['| a | b |', '| --- | --- |', '| 1 | X |', '| 3 | 4 |'].join('\n');
    const plan = planWriteBack(text, originOf(text), next, '\n');
    if (plan.kind !== 'edit') throw new Error('edit のはず');
    const written = parseTable(next);
    expect(originAfterWriteBack(plan, written)).toEqual({
      kind: 'existing',
      startLine: 2,
      endLine: 5,
      raw: next,
      table: written,
    });
    expect(relocate(apply(text, plan), originAfterWriteBack(plan, written))).not.toBeNull();
  });

  it('noop の計画からも作る', () => {
    const text = ['# 見出し', '', TABLE, '', '後書き'].join('\n');
    const plan = planWriteBack(text, originOf(text), TABLE, '\n');
    if (plan.kind !== 'noop') throw new Error('noop のはず');
    const table = parseTable(TABLE);
    expect(originAfterWriteBack(plan, table)).toEqual({ kind: 'existing', startLine: 2, endLine: 4, raw: TABLE, table });
  });

  it('新しい表を挿入したあとは、既存の表の出どころになる', () => {
    const NEW = ['|  |', '| --- |'].join('\n');
    const plan = planInsert(['段落です', '後書き'].join('\n'), 0, NEW, '\n');
    const table = parseTable(NEW);
    expect(originAfterWriteBack(plan, table)).toEqual({ kind: 'existing', startLine: 2, endLine: 3, raw: NEW, table });
  });
});

describe('書き戻しの計画の型', () => {
  it('計画の欄は書き換えられない（型）', () => {
    const text = ['# 見出し', '', TABLE, '', '後書き'].join('\n');
    const plan = planWriteBack(text, originOf(text), TABLE, '\n');
    if (plan.kind !== 'noop') throw new Error('noop のはず');
    // @ts-expect-error readonly
    plan.newStartLine = 0;
    const edit = planInsert('段落です', 0, TABLE, '\n');
    // @ts-expect-error readonly
    edit.text = '';
    // @ts-expect-error readonly
    edit.start = 0;
  });
});
