import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { formatTable } from '../../src/markdown/format';
import { locateTables } from '../../src/document/locate';
import { parseTableLines } from '../../src/markdown/parse';
import type { Alignment } from '../../src/table/alignment';
import { ColumnSelection } from '../../src/table/columnSelection';
import { Table } from '../../src/table/table';

const here = dirname(fileURLToPath(import.meta.url));
const samplePath = join(here, '..', '..', '..', '..', 'samples', 'basics', 'tables.md');

/** 表テキスト → 正準形（表ビューを開いて何も変えずに書き戻した結果と同じ） */
function fmt(tableText: string): string {
  const parsed = parseTableLines(tableText.split(/\r?\n/));
  if (parsed === null) throw new Error(`表として読めない: ${tableText}`);
  return formatTable(parsed.table);
}

describe('決定論: 正準形の不動点と冪等（受入基準 2）', () => {
  const text = readFileSync(samplePath, 'utf8');
  const tables = locateTables(text);

  it('同梱サンプルの 4 表すべてで fmt(fmt(t)) === fmt(t)', () => {
    expect(tables.length).toBe(4);
    for (const t of tables) {
      const once = fmt(t.raw);
      expect(fmt(once)).toBe(once);
    }
  });

  it('正準形で書かれた表（1・3・4 番目）は書き戻しても 1 バイトも変わらない', () => {
    for (const index of [0, 2, 3]) {
      const raw = tables[index]!.raw.replace(/\r\n/g, '\n');
      expect(fmt(raw)).toBe(raw);
    }
  });

  it('外枠なしの表（2 番目）は正準形へ収束し、以後は不動点', () => {
    const raw = tables[1]!.raw.replace(/\r\n/g, '\n');
    const once = fmt(raw);
    expect(once).not.toBe(raw);
    expect(once).toBe('| 項目 | 内容 |\n| --- | --- |\n| 種別 | 区分コード |\n| 名称 | 全角 20 文字まで |');
    expect(fmt(once)).toBe(once);
  });
});

describe('決定論: parse ∘ format が恒等（受入基準 2）', () => {
  const values = [
    'a',
    '',
    '  前後に空白は入らない  '.trim(),
    'a | b',
    'a \\| b',
    'C:\\temp\\a',
    '1\n2\n3',
    '全角の値',
    '---',
    ':---:',
    '<b>タグ風</b>',
    '#見出し風',
    '> 引用風',
  ];

  it('多様な値のモデルが format → parse で同じモデルに戻る', () => {
    for (const value of values) {
      const model = Table.create([['見出し', value], ['x', value]], ['none', 'right']);
      const parsed = parseTableLines(formatTable(model).split('\n'));
      expect(parsed?.table, `値: ${JSON.stringify(value)}`).toEqual(model);
    }
  });

  it('1 × 1 の空表も往復する', () => {
    const model = Table.create([['']], ['none']);
    expect(parseTableLines(formatTable(model).split('\n'))?.table).toEqual(model);
  });

  it('配置 4 種が往復する', () => {
    const model = Table.create([['a', 'b', 'c', 'd']], ['none', 'left', 'center', 'right']);
    expect(parseTableLines(formatTable(model).split('\n'))?.table).toEqual(model);
  });

  it('多列・多行でも往復する', () => {
    const rows = Array.from({ length: 5 }, (_, r) => Array.from({ length: 30 }, (_, c) => `r${r}c${c}`));
    const model = Table.create(rows, new Array<Alignment>(30).fill('none'));
    expect(parseTableLines(formatTable(model).split('\n'))?.table).toEqual(model);
  });
});

describe('決定論: 手書きの表記ゆれが同じ正準形へ収束する（受入基準 2）', () => {
  it('外枠あり / 外枠なし / パディング違い が同一の正準形になる', () => {
    const a = ['| 項目 | 内容 |', '| --- | --- |', '| a | b |'].join('\n');
    const b = ['項目 | 内容', '--- | ---', 'a | b'].join('\n');
    const c = ['|項目|内容|', '|-|-|', '|   a   |   b   |'].join('\n');
    expect(fmt(a)).toBe(a);
    expect(fmt(b)).toBe(a);
    expect(fmt(c)).toBe(a);
  });

  it('`<br>` の 3 表記が同じ正準形になる', () => {
    const make = (br: string): string => ['| a |', '| --- |', `| 1${br}2 |`].join('\n');
    const canonical = make('<br>');
    expect(fmt(make('<br>'))).toBe(canonical);
    expect(fmt(make('<br/>'))).toBe(canonical);
    expect(fmt(make('<br />'))).toBe(canonical);
    expect(fmt(make('<BR>'))).toBe(canonical);
  });

  it('配置の書き方（`:-:` と `:---:`）が同じ正準形になる', () => {
    const short = ['| a |', '|:-:|'].join('\n');
    expect(fmt(short)).toBe('| a |\n| :---: |');
  });
});

describe('決定論: 配置を変えた後も 4 性質が保たれる（受入基準 9）', () => {
  const text = readFileSync(samplePath, 'utf8');
  const tables = locateTables(text);
  const aligns: Alignment[] = ['none', 'left', 'center', 'right'];

  it('setAlignment 後の format が不動点・冪等で、parse ∘ format が恒等', () => {
    for (const t of tables) {
      for (const align of aligns) {
        const model = t.table.setAlignment(ColumnSelection.of([0]), align);
        const once = formatTable(model);
        expect(fmt(once)).toBe(once);
        expect(parseTableLines(once.split('\n'))?.table).toEqual(model);
      }
    }
  });

  it('配置だけを変えた表の差分は区切り行 1 行に収まる', () => {
    const t = tables[0]!;
    const before = formatTable(t.table).split('\n');
    const after = formatTable(t.table.setAlignment(ColumnSelection.of([0, 1, 2]), 'none')).split('\n');
    expect(after.length).toBe(before.length);
    const changed = before.filter((line, i) => line !== after[i]);
    expect(changed).toEqual(['| :--- | :---: | ---: |']);
    expect(after[1]).toBe('| --- | --- | --- |');
  });
});
