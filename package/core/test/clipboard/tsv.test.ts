import { describe, expect, it } from 'vitest';
import { fromTsv, toSingleCellText, toTsv } from '../../src/clipboard/tsv';

/** 垂直タブ（保険。実機の Word の手動改行は CRLF で来る＝html.ts が受ける）。生の制御文字をソースに書かない */
const VT = String.fromCharCode(11);

describe('toTsv（Excel が受け取れる形・受入基準 3）', () => {
  it('セル区切りはタブ・行区切りは CRLF・引用が要らないセルは素のまま', () => {
    expect(toTsv([['a', 'b'], ['c', 'd']])).toBe('a\tb\r\nc\td');
    expect(toTsv([['全角', '']])).toBe('全角\t');
  });

  it('タブ・改行・二重引用符を含むセルだけ引用し、内部の " は "" に、改行は LF のまま', () => {
    expect(toTsv([['a\tb']])).toBe('"a\tb"');
    expect(toTsv([['1\n2']])).toBe('"1\n2"');
    expect(toTsv([['He said "hi"']])).toBe('"He said ""hi"""');
    expect(toTsv([['plain', '1\n2', 'x']])).toBe('plain\t"1\n2"\tx');
  });

  it('1 × 1 でも規則は同じ（1 セルの特例は toSingleCellText 側）', () => {
    expect(toTsv([['1\n2']])).toBe('"1\n2"');
    expect(toTsv([['a']])).toBe('a');
  });
});

describe('toSingleCellText（1 セルのコピー・判断 13）', () => {
  it('改行を <br> にした素の値。囲みも区切りも付けない', () => {
    expect(toSingleCellText('1\n2')).toBe('1<br>2');
    expect(toSingleCellText('He said "hi"')).toBe('He said "hi"');
    expect(toSingleCellText('a\tb')).toBe('a\tb');
  });

  it('fromTsv が 1 × 1 の改行入りセルへ戻す', () => {
    expect(fromTsv(toSingleCellText('1\n2'))).toEqual([['1\n2']]);
  });
});

describe('fromTsv（Excel の出力を厳密に・それ以外は素のテキスト・判断 18）', () => {
  it('タブ区切りと CRLF / LF / CR のどの行区切りも読む', () => {
    expect(fromTsv('a\tb\r\nc\td')).toEqual([['a', 'b'], ['c', 'd']]);
    expect(fromTsv('a\tb\nc\td')).toEqual([['a', 'b'], ['c', 'd']]);
    expect(fromTsv('a\tb\rc\td')).toEqual([['a', 'b'], ['c', 'd']]);
  });

  it('引用を解き "" を " に戻す。引用の中のタブ・改行は内容のまま（CRLF / CR は LF）', () => {
    expect(fromTsv('"a\tb"\tc')).toEqual([['a\tb', 'c']]);
    expect(fromTsv('"1\n2"\tx\r\ny\tz')).toEqual([['1\n2', 'x'], ['y', 'z']]);
    expect(fromTsv('"1\r\n2"')).toEqual([['1\n2']]);
    expect(fromTsv('"1\r2"')).toEqual([['1\n2']]);
    expect(fromTsv('"He said ""hi"""')).toEqual([['He said "hi"']]);
  });

  it('先頭以外の " や閉じない引用は素のテキスト（Excel 以外からの貼り付け）', () => {
    expect(fromTsv('5" pipe\tx')).toEqual([['5" pipe', 'x']]);
    expect(fromTsv('"abc\tx')).toEqual([['"abc', 'x']]);
    expect(fromTsv('"a"b\tx')).toEqual([['"a"b', 'x']]);
    expect(fromTsv('"')).toEqual([['"']]);
    expect(fromTsv('""')).toEqual([['']]);
  });

  it('垂直タブは改行として読む（保険。Word の手動改行は実機では CRLF で来るため HTML 経路が受ける）', () => {
    expect(fromTsv('1' + VT + '2\tx')).toEqual([['1\n2', 'x']]);
    expect(fromTsv('"1' + VT + '2"')).toEqual([['1\n2']]);
  });

  it('`<br>` の 3 表記は改行に戻す（toSingleCellText の逆変換）', () => {
    expect(fromTsv('1<br>2\t3<br/>4\t5<BR />6')).toEqual([['1\n2', '3\n4', '5\n6']]);
  });

  it('末尾の空行だけ落とし、タブだけの行は空セルの行として残す', () => {
    expect(fromTsv('a\tb\r\n')).toEqual([['a', 'b']]);
    expect(fromTsv('a\tb\r\n\r\n\r\n')).toEqual([['a', 'b']]);
    expect(fromTsv('a\tb\r\n\t\r\n')).toEqual([['a', 'b'], ['', '']]);
    expect(fromTsv('\r\na')).toEqual([[''], ['a']]);
  });

  it('列数は最大の行に合わせ、足りない行は空セルで埋める', () => {
    expect(fromTsv('a\tb\tc\r\nd')).toEqual([['a', 'b', 'c'], ['d', '', '']]);
    expect(fromTsv('a\r\nb\tc')).toEqual([['a', ''], ['b', 'c']]);
  });

  it('空のテキストは []（貼り付けるものがない）', () => {
    expect(fromTsv('')).toEqual([]);
    expect(fromTsv('\r\n')).toEqual([]);
    expect(fromTsv('\n\n')).toEqual([]);
  });

  it('値の trim は行わない（Table.pasteBlock の normalizeCellValue が担う）', () => {
    expect(fromTsv(' a \t b ')).toEqual([[' a ', ' b ']]);
  });
});

describe('往復 fromTsv(toTsv(rows)) === rows（受入基準 3）', () => {
  const values = ['a', '', 'a\tb', '1\n2', '1\n\n2', 'He said "hi"', '"', '""', '"quoted"', '全角の値', '5" pipe', ' 前後空白 ', '|', 'a | b'];

  it('多様な値の 2 × 2 が元に戻る', () => {
    for (const v of values) {
      const rows = [['見出し', v], [v, 'x']];
      expect(fromTsv(toTsv(rows)), JSON.stringify(v)).toEqual(rows);
    }
  });

  it('1 × 1 も元に戻る（タブ・改行・引用符を含む値でも）', () => {
    // 空文字だけは toTsv が '' になり fromTsv が []（貼り付けるものがない）を返すので対象外
    for (const v of values.filter((x) => x !== '')) expect(fromTsv(toTsv([[v]])), JSON.stringify(v)).toEqual([[v]]);
  });

  it('空セルだけの行・列も元に戻る', () => {
    const rows = [['', ''], ['', 'x'], ['', '']];
    expect(fromTsv(toTsv(rows))).toEqual(rows);
  });
});
