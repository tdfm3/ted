import { describe, expect, it } from 'vitest';
import { errorsOf, inspect, TED_RULES } from '../../src/table/inspection';
import { Table } from '../../src/table/table';
import type { Alignment } from '../../src/table/alignment';

function t(rows: string[][], alignments: Alignment[]): Table {
  return Table.create(rows, alignments);
}

function rules(table: Table): string[] {
  return inspect(table).map((i) => i.rule);
}

describe('TED_RULES（ルール一覧）', () => {
  it('TED001〜006 を重要度つきで持つ', () => {
    expect(TED_RULES.map((r) => r.rule)).toEqual(['TED001', 'TED002', 'TED003', 'TED004', 'TED005', 'TED006']);
    expect(TED_RULES.filter((r) => r.severity === 'error').map((r) => r.rule)).toEqual(['TED001', 'TED005']);
  });
});

describe('TED001: 表が空（error）', () => {
  it('全セルが空なら 1 件だけ返す（他のルールは出さない）', () => {
    const issues = inspect(t([['', ''], ['', '']], ['none', 'none']));
    expect(issues.length).toBe(1);
    expect(issues[0]!.rule).toBe('TED001');
    expect(issues[0]!.severity).toBe('error');
    expect(issues[0]!.params).toEqual({});
    expect(issues[0]!.cells).toEqual([{ row: 0, column: 0 }]);
  });

  it('新規表の初期状態（1 × 1 の空）も error', () => {
    expect(rules(t([['']], ['none']))).toEqual(['TED001']);
  });

  it('1 セルでも値があれば出ない', () => {
    expect(rules(t([['a', '']], ['none', 'none']))).not.toContain('TED001');
  });
});

describe('TED002: 見出し行が全て空（warning）', () => {
  it('本体に値があってヘッダが空なら警告し、ヘッダ全セルを指す', () => {
    const issues = inspect(t([['', ''], ['a', 'b']], ['none', 'none']));
    const ted002 = issues.find((i) => i.rule === 'TED002')!;
    expect(ted002.severity).toBe('warning');
    expect(ted002.params).toEqual({});
    expect(ted002.cells).toEqual([{ row: 0, column: 0 }, { row: 0, column: 1 }]);
  });

  it('ヘッダに値があれば出ない', () => {
    expect(rules(t([['h', ''], ['a', 'b']], ['none', 'none']))).not.toContain('TED002');
  });
});

describe('TED003: 全て空の行 / 列（warning）', () => {
  it('本体行が全て空なら行番号つきで警告する', () => {
    const issues = inspect(t([['h1', 'h2'], ['', ''], ['a', 'b']], ['none', 'none']));
    const row = issues.filter((i) => i.rule === 'TED003').find((i) => 'row' in i.params)!;
    expect(row.severity).toBe('warning');
    expect(row.params).toEqual({ row: 2 });
    expect(row.cells).toEqual([{ row: 1, column: 0 }, { row: 1, column: 1 }]);
  });

  it('列が全て空なら列ラベルつきで警告する', () => {
    const issues = inspect(t([['h1', ''], ['a', '']], ['none', 'none']));
    const col = issues.filter((i) => i.rule === 'TED003').find((i) => 'column' in i.params)!;
    expect(col.severity).toBe('warning');
    expect(col.params).toEqual({ column: 'B' });
    expect(col.cells).toEqual([{ row: 0, column: 1 }, { row: 1, column: 1 }]);
  });

  it('ヘッダ行は「空の行」の対象にしない（TED002 の担当）', () => {
    const issues = inspect(t([['', ''], ['a', 'b']], ['none', 'none']));
    expect(issues.filter((i) => i.rule === 'TED003' && 'row' in i.params).length).toBe(0);
  });

  it('すべて埋まっていれば出ない', () => {
    expect(rules(t([['h1', 'h2'], ['a', 'b']], ['none', 'none']))).toEqual([]);
  });
});

describe('TED004: 見出しの重複（warning）', () => {
  it('重複した名前とセルを挙げる', () => {
    const issues = inspect(t([['項目', 'x', '項目'], ['a', 'b', 'c']], ['none', 'none', 'none']));
    const dup = issues.find((i) => i.rule === 'TED004')!;
    expect(dup.severity).toBe('warning');
    expect(dup.params).toEqual({ name: '項目', cells: 'A1, C1' });
    expect(dup.cells).toEqual([{ row: 0, column: 0 }, { row: 0, column: 2 }]);
  });

  it('空のヘッダ名は重複と見なさない', () => {
    const issues = inspect(t([['', '', 'x'], ['a', 'b', 'c']], ['none', 'none', 'none']));
    expect(issues.map((i) => i.rule)).not.toContain('TED004');
  });

  it('名前が違えば出ない', () => {
    expect(rules(t([['a', 'b'], ['1', '2']], ['none', 'none']))).toEqual([]);
  });
});

describe('TED005: 制御文字（error）', () => {
  it('タブ・改行以外の制御文字を error にする', () => {
    const bel = String.fromCharCode(7); // 生の制御文字をソースに書かないため組み立てる
    const issues = inspect(t([['h', 'x'], ['a', 'b' + bel + 'c']], ['none', 'none']));
    const ted005 = issues.find((i) => i.rule === 'TED005')!;
    expect(ted005.severity).toBe('error');
    expect(ted005.params).toEqual({ cell: 'B2' });
    expect(ted005.cells).toEqual([{ row: 1, column: 1 }]);
    expect(errorsOf(issues).length).toBe(1);
  });

  it('改行とタブは通す', () => {
    expect(rules(t([['h', 'x'], ['1\n2', 'a\tb']], ['none', 'none']))).toEqual([]);
  });
});

describe('TED006: 文字として書かれた <br>（warning）', () => {
  it('3 表記のいずれも警告する', () => {
    for (const br of ['<br>', '<br/>', '<br />', '<BR>']) {
      const issues = inspect(t([['h'], [`a${br}b`]], ['none']));
      const ted006 = issues.find((i) => i.rule === 'TED006')!;
      expect(ted006.severity).toBe('warning');
      expect(ted006.params).toEqual({ cell: 'A2' });
      expect(ted006.cells).toEqual([{ row: 1, column: 0 }]);
    }
  });

  it('実際の改行は警告しない（保存時に <br> へ変換される正しい形）', () => {
    expect(rules(t([['h'], ['a\nb']], ['none']))).toEqual([]);
  });
});

describe('errorsOf（書き戻しの可否）', () => {
  it('warning だけなら error は 0 件（書き戻せる）', () => {
    const issues = inspect(t([['', ''], ['a', 'b']], ['none', 'none']));
    expect(issues.length).toBeGreaterThan(0);
    expect(errorsOf(issues)).toEqual([]);
  });
});
