import { describe, expect, it } from 'vitest';
import { hasUnescapedPipe, isDelimiterRow, parseTableLines, splitRow, unescapeCell } from '../../src/markdown/parse';

describe('splitRow（行 → セル）', () => {
  it('外枠ありの行を分ける（前後の空白は落とす）', () => {
    expect(splitRow('| a | b |').cells).toEqual(['a', 'b']);
    expect(splitRow('|a|b|').cells).toEqual(['a', 'b']);
    expect(splitRow('   | a | b |   ').cells).toEqual(['a', 'b']);
  });

  it('外枠なしの行も分ける', () => {
    expect(splitRow('a | b').cells).toEqual(['a', 'b']);
    expect(splitRow('a | b | c').cells).toEqual(['a', 'b', 'c']);
  });

  it('片側だけ外枠がある行も分ける', () => {
    expect(splitRow('| a | b').cells).toEqual(['a', 'b']);
    expect(splitRow('a | b |').cells).toEqual(['a', 'b']);
  });

  it('空セルは空文字（`|  |` は 1 セル）', () => {
    expect(splitRow('|  |').cells).toEqual(['']);
    expect(splitRow('| a |  | c |').cells).toEqual(['a', '', 'c']);
  });

  it('`\\|` は区切りにせず内容の `|` として読む', () => {
    expect(splitRow('| a \\| b | c |').cells).toEqual(['a | b', 'c']);
    expect(splitRow('| \\|\\| |').cells).toEqual(['||']);
  });

  it('spans は元の行における trim 後のセル内容の範囲', () => {
    const { spans } = splitRow('| ab | c |');
    expect(spans[0]).toEqual({ start: 2, end: 4 });
    expect(spans[1]).toEqual({ start: 7, end: 8 });
    const empty = splitRow('|  |');
    expect(empty.spans[0]!.start).toBe(empty.spans[0]!.end);
  });

  it('全角文字でも spans が内容を指す', () => {
    const line = '| 項目 | 内容 |';
    const { cells, spans } = splitRow(line);
    expect(cells).toEqual(['項目', '内容']);
    expect(line.slice(spans[0]!.start, spans[0]!.end)).toBe('項目');
    expect(line.slice(spans[1]!.start, spans[1]!.end)).toBe('内容');
  });
});

describe('hasUnescapedPipe', () => {
  it('エスケープされていない `|` だけを見つける', () => {
    expect(hasUnescapedPipe('a | b')).toBe(true);
    expect(hasUnescapedPipe('a \\| b')).toBe(false);
    expect(hasUnescapedPipe('ただの文')).toBe(false);
  });
});

describe('unescapeCell', () => {
  it('`\\|` を `|` に戻す（直前の 1 つだけ）', () => {
    expect(unescapeCell('a \\| b')).toBe('a | b');
    expect(unescapeCell('a \\\\| b')).toBe('a \\| b');
  });

  it('`<br>` の 3 表記を改行にする（大小無視）', () => {
    expect(unescapeCell('1<br>2')).toBe('1\n2');
    expect(unescapeCell('1<br/>2')).toBe('1\n2');
    expect(unescapeCell('1<br />2')).toBe('1\n2');
    expect(unescapeCell('1<BR>2')).toBe('1\n2');
  });
});

describe('isDelimiterRow（区切り行と配置）', () => {
  it('配置 4 種を読み取る', () => {
    expect(isDelimiterRow('| --- | :--- | :---: | ---: |')).toEqual(['none', 'left', 'center', 'right']);
    expect(isDelimiterRow('|-|:-|:-:|-:|')).toEqual(['none', 'left', 'center', 'right']);
    expect(isDelimiterRow('--- | ---')).toEqual(['none', 'none']);
  });

  it('`|` の無い行は区切り行にしない（setext 見出しの `---` を拾わない）', () => {
    expect(isDelimiterRow('---')).toBeNull();
    expect(isDelimiterRow('   ---   ')).toBeNull();
  });

  it('`-` 以外を含むセルがあれば区切り行にしない', () => {
    expect(isDelimiterRow('| --- | a |')).toBeNull();
    expect(isDelimiterRow('| :: | --- |')).toBeNull();
    expect(isDelimiterRow('|  | --- |')).toBeNull();
  });
});

describe('parseTableLines（ヘッダ + 区切り + 本体 → モデル）', () => {
  it('本体なし（ヘッダ + 区切りだけ）でも表として成立する', () => {
    const r = parseTableLines(['| a | b |', '| --- | --- |']);
    expect(r?.table.rows).toEqual([['a', 'b']]);
    expect(r?.table.alignments).toEqual(['none', 'none']);
  });

  it('本体行の余剰セルは捨て、不足は空文字で埋める', () => {
    const r = parseTableLines(['| a | b |', '| --- | --- |', '| 1 | 2 | 3 |', '| 9 |']);
    expect(r?.table.rows).toEqual([['a', 'b'], ['1', '2'], ['9', '']]);
    expect(r?.spans.every((row) => row.length === 2)).toBe(true);
  });

  it('区切り行のセル数がヘッダと違えば表にしない', () => {
    expect(parseTableLines(['| a | b |', '| --- |'])).toBeNull();
    expect(parseTableLines(['| a |', '| --- | --- |'])).toBeNull();
  });

  it('ヘッダ行に `|` が無ければ表にしない（段落を巻き込まない）', () => {
    expect(parseTableLines(['ただの段落', '| --- |'])).toBeNull();
  });

  it('2 行に満たなければ null', () => {
    expect(parseTableLines(['| a |'])).toBeNull();
    expect(parseTableLines([])).toBeNull();
  });

  it('`<br>` は改行として、`\\|` は `|` として読む', () => {
    const r = parseTableLines(['| a | b |', '| --- | --- |', '| 1<br>2 | x \\| y |']);
    expect(r?.table.rows[1]).toEqual(['1\n2', 'x | y']);
  });
});
