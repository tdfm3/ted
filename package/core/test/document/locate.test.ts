import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  cellRangeAt,
  findTableAtLine,
  locateTables,
  looksLikeUnsupportedTable,
  splitLines,
  tableNumber,
  type TableLocation,
} from '../../src/document/locate';

const here = dirname(fileURLToPath(import.meta.url));
const samplePath = join(here, '..', '..', '..', '..', 'samples', 'basics', 'tables.md');

describe('splitLines（行とオフセット）', () => {
  it('LF / CRLF のどちらでも行テキストに改行を含めない', () => {
    expect(splitLines('a\nb').map((l) => l.text)).toEqual(['a', 'b']);
    expect(splitLines('a\r\nb').map((l) => l.text)).toEqual(['a', 'b']);
  });

  it('start / next が文書オフセット（CRLF は 2 文字ぶん進む）', () => {
    const lines = splitLines('ab\r\ncd');
    expect(lines[0]).toEqual({ text: 'ab', start: 0, next: 4 });
    expect(lines[1]).toEqual({ text: 'cd', start: 4, next: 6 });
  });

  it('末尾が改行なら最終行を作らない', () => {
    expect(splitLines('a\n').map((l) => l.text)).toEqual(['a']);
    expect(splitLines('').length).toBe(0);
  });
});

describe('locateTables（同梱サンプル・受入基準 1）', () => {
  const text = readFileSync(samplePath, 'utf8');
  const tables = locateTables(text);

  it('コードブロック内の 1 表を除く 4 表を返す', () => {
    expect(tables.length).toBe(4);
    expect(tables.map((t) => t.table.rows[0])).toEqual([
      ['項目', '内容', '必須'],
      ['項目', '内容'],
      ['記法', '意味'],
      ['欄', '説明'],
    ]);
  });

  it('raw は text.slice(start, end) と一致し、行範囲と対応する', () => {
    const lines = splitLines(text);
    for (const t of tables) {
      expect(text.slice(t.start, t.end)).toBe(t.raw);
      expect(t.start).toBe(lines[t.startLine]!.start);
      expect(t.end).toBe(lines[t.endLine]!.start + lines[t.endLine]!.text.length);
      expect(t.raw.split(/\r?\n/).length).toBe(t.endLine - t.startLine + 1);
    }
  });

  it('外枠なしの表（2 番目）も検出し、配置は既定', () => {
    expect(tables[1]!.table.alignments).toEqual(['none', 'none']);
    expect(tables[1]!.table.rows[1]).toEqual(['種別', '区分コード']);
  });

  it('配置つきの表（1 番目）は列ごとの配置を持つ（左寄せ / 中央 / 右寄せの 3 種）', () => {
    expect(tables[0]!.table.alignments).toEqual(['left', 'center', 'right']);
  });

  it('`\\|` と `<br>` を含む表の値が復元される', () => {
    expect(tables[2]!.table.rows[1]).toEqual(['A | B', 'A または B']);
    expect(tables[3]!.table.rows[1]).toEqual(['摘要', '1 行目\n2 行目']);
  });

  it('コードブロック内の表は対象外（「これは」で始まる表が無い）', () => {
    expect(tables.some((t) => t.table.rows[0]![0] === 'これは')).toBe(false);
  });
});

describe('locateTables（fence の扱い）', () => {
  const table = ['| a | b |', '| --- | --- |', '| 1 | 2 |'].join('\n');

  it('``` fence の中は対象外', () => {
    expect(locateTables(['```', table, '```'].join('\n'))).toEqual([]);
  });

  it('~~~ fence の中も対象外', () => {
    expect(locateTables(['~~~markdown', table, '~~~'].join('\n'))).toEqual([]);
  });

  it('閉じていない fence は文書末尾まで対象外', () => {
    expect(locateTables(['```', table].join('\n'))).toEqual([]);
  });

  it('fence の外に戻れば検出する', () => {
    const text = ['```', '| x | y |', '| --- | --- |', '```', '', table].join('\n');
    const tables = locateTables(text);
    expect(tables.length).toBe(1);
    expect(tables[0]!.table.rows[0]).toEqual(['a', 'b']);
  });

  it('4 個以上のバッククォートの fence も閉じるまで対象外', () => {
    expect(locateTables(['````', '```', table, '```', '````'].join('\n'))).toEqual([]);
  });
});

describe('locateTables（表にしない行）', () => {
  const delim = '| --- | --- |';

  it('引用（>）とリストの中の表は対象外', () => {
    expect(locateTables(['> | a | b |', `> ${delim}`].join('\n'))).toEqual([]);
    expect(locateTables(['- | a | b |', `- ${delim}`].join('\n'))).toEqual([]);
    expect(locateTables(['1. | a | b |', `1. ${delim}`].join('\n'))).toEqual([]);
  });

  it('4 空白字下げ（コードブロック）は対象外', () => {
    expect(locateTables(['    | a | b |', `    ${delim}`].join('\n'))).toEqual([]);
  });

  it('見出し行は表のヘッダにしない', () => {
    expect(locateTables(['# | a | b |', delim].join('\n'))).toEqual([]);
  });

  it('`|` を持たない行は本体の終わり（段落を巻き込まない）', () => {
    const text = ['| a | b |', delim, '| 1 | 2 |', 'ただの段落'].join('\n');
    const t = locateTables(text)[0]!;
    expect(t.endLine).toBe(2);
    expect(t.table.rows.length).toBe(2);
  });

  it('空行で本体が終わる', () => {
    const text = ['| a | b |', delim, '| 1 | 2 |', '', '| 9 | 9 |'].join('\n');
    const tables = locateTables(text);
    expect(tables.length).toBe(1);
    expect(tables[0]!.endLine).toBe(2);
  });

  it('setext 見出し（`abc` + `---`）を表にしない', () => {
    expect(locateTables(['abc', '---'].join('\n'))).toEqual([]);
  });

  // 字下げされた表を正準形（字下げなし）で書き戻すと箇条書きから飛び出すため、
  // ヘッダ行に字下げがあれば表の始まりにしない（受入基準 8・実機確認で判明）
  it('箇条書きの中の字下げ表は対象外（2 個 / 3 個の字下げ）', () => {
    for (const pad of ['  ', '   ']) {
      const text = ['- 手順', `${pad}| a | b |`, `${pad}${delim}`, `${pad}| 1 | 2 |`].join('\n');
      expect(locateTables(text)).toEqual([]);
    }
  });

  it('字下げされたヘッダ行は表の始まりにしない（空白 1 個でも）', () => {
    expect(locateTables([' | a | b |', ` ${delim}`].join('\n'))).toEqual([]);
  });

  it('字下げのないヘッダ行なら本体行が字下げされていても検出する', () => {
    const text = ['| a | b |', delim, '  | 1 | 2 |'].join('\n');
    const t = locateTables(text)[0]!;
    expect(t.endLine).toBe(2);
    expect(t.table.rows[1]).toEqual(['1', '2']);
  });
});

describe('looksLikeUnsupportedTable（対象外の表の上での新規作成を止める）', () => {
  const delim = '| --- | --- |';

  it('箇条書きの中の字下げ表の各行で true', () => {
    const text = ['- 手順', '  | a | b |', `  ${delim}`, '  | 1 | 2 |'].join('\n');
    for (const line of [1, 2, 3]) {
      expect(looksLikeUnsupportedTable(text, line)).toBe(true);
    }
  });

  it('引用の中の表とコードブロックの中の表でも true', () => {
    const quote = ['> | a | b |', `> ${delim}`, '> | 1 | 2 |'].join('\n');
    expect(looksLikeUnsupportedTable(quote, 1)).toBe(true);
    const fenced = ['```markdown', '| a | b |', delim, '| 1 | 2 |', '```'].join('\n');
    expect(looksLikeUnsupportedTable(fenced, 2)).toBe(true);
  });

  it('扱える表の中や、表でない行では false', () => {
    const text = ['前書き', '| a | b |', delim, '| 1 | 2 |', '', 'ただの段落'].join('\n');
    for (const line of [0, 1, 2, 3, 4, 5]) {
      expect(looksLikeUnsupportedTable(text, line)).toBe(false);
    }
  });

  it('区切り行を持たない箇条書き（表に見えない）では false', () => {
    const text = ['- 手順 | 補足', '- 次の手順 | 補足'].join('\n');
    expect(looksLikeUnsupportedTable(text, 0)).toBe(false);
  });
});

describe('locateTables（オフセットと CRLF）', () => {
  it('CRLF 文書でも start / end が文書オフセットと一致する', () => {
    const text = ['前書き', '', '| a | b |', '| --- | --- |', '| 1 | 2 |', '', '後書き'].join('\r\n');
    const t = locateTables(text)[0]!;
    expect(t.startLine).toBe(2);
    expect(t.endLine).toBe(4);
    expect(text.slice(t.start, t.end)).toBe(t.raw);
    expect(t.raw.startsWith('| a | b |')).toBe(true);
    expect(t.raw.endsWith('| 1 | 2 |')).toBe(true);
  });

  it('文書末尾に改行が無くても最終行まで取れる', () => {
    const text = '| a | b |\n| --- | --- |\n| 1 | 2 |';
    const t = locateTables(text)[0]!;
    expect(t.end).toBe(text.length);
  });

  it('連続する 2 つの表を別々に返す', () => {
    const text = ['| a |', '| --- |', '', '| b |', '| --- |'].join('\n');
    const tables = locateTables(text);
    expect(tables.length).toBe(2);
    expect(tables.map((t) => t.startLine)).toEqual([0, 3]);
  });
});

describe('findTableAtLine', () => {
  const text = ['前書き', '| a | b |', '| --- | --- |', '| 1 | 2 |', '後書き'].join('\n');

  it('表の中のどの行からでも同じ表を返す', () => {
    for (const line of [1, 2, 3]) {
      expect(findTableAtLine(text, line)?.startLine).toBe(1);
    }
  });

  it('表の外なら null', () => {
    expect(findTableAtLine(text, 0)).toBeNull();
    expect(findTableAtLine(text, 4)).toBeNull();
  });
});

describe('tableNumber（表の番号）', () => {
  const table = ['| a | b |', '| --- | --- |', '| 1 | 2 |'];
  const text = ['# 見出し', '', ...table, '', '```', ...table, '```', '', ...table].join('\n');

  it('文書の先頭から数えた番号（1 始まり）を返す', () => {
    expect(tableNumber(text, 2)).toBe(1);
    expect(tableNumber(text, 12)).toBe(2);
  });

  it('コードブロックの中の表は数えない', () => {
    expect(locateTables(text).map((t) => t.startLine)).toEqual([2, 12]);
    expect(tableNumber(text, 7)).toBe(0);
  });

  it('その行から始まる表が無ければ 0', () => {
    expect(tableNumber(text, 0)).toBe(0);
    expect(tableNumber(text, 3)).toBe(0);
    expect(tableNumber('', 0)).toBe(0);
  });
});

describe('cellRangeAt（セルの文書の中の位置）', () => {
  // 0 行目は表の外。表は 1 行目（見出し）から 4 行目まで。2 行目は区切り行
  const text = ['intro', '| a | bb |', '| --- | --- |', '| 1 | 2 |', '| 3 | 4 |'].join('\n');
  const location = locateTables(text)[0]!;

  it('見出し行は、表の先頭行', () => {
    expect(cellRangeAt(location, { row: 0, column: 0 })).toEqual({ line: 1, start: 2, end: 3 });
    expect(cellRangeAt(location, { row: 0, column: 1 })).toEqual({ line: 1, start: 6, end: 8 });
  });

  it('2 行目以降は、区切り行を飛ばして数える', () => {
    expect(cellRangeAt(location, { row: 1, column: 0 })).toEqual({ line: 3, start: 2, end: 3 });
    expect(cellRangeAt(location, { row: 2, column: 1 })).toEqual({ line: 4, start: 6, end: 7 });
  });

  it('表の外の行と列は null', () => {
    expect(cellRangeAt(location, { row: 3, column: 0 })).toBeNull();
    expect(cellRangeAt(location, { row: 0, column: 2 })).toBeNull();
  });

  it('位置の無いセルは null', () => {
    const noSpans: TableLocation = { ...location, spans: [location.spans[0]!] };
    expect(cellRangeAt(noSpans, { row: 1, column: 0 })).toBeNull();
  });

  it('幅 0 のセルは、1 文字分の幅にする', () => {
    const zeroWidth: TableLocation = {
      ...location,
      spans: [[{ start: 4, end: 4 }, ...location.spans[0]!.slice(1)], ...location.spans.slice(1)],
    };
    expect(cellRangeAt(zeroWidth, { row: 0, column: 0 })).toEqual({ line: 1, start: 4, end: 5 });
  });
});
