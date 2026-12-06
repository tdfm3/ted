import { describe, expect, it } from 'vitest';
import { escapeCell, formatSeparator, formatTable } from '../../src/markdown/format';
import { Table } from '../../src/table/table';

describe('escapeCell', () => {
  it('`|` の直前に `\\` を 1 つ足す', () => {
    expect(escapeCell('a | b')).toBe('a \\| b');
    expect(escapeCell('||')).toBe('\\|\\|');
  });

  it('改行を `<br>` にする', () => {
    expect(escapeCell('1\n2')).toBe('1<br>2');
    expect(escapeCell('1\r\n2')).toBe('1<br>2');
  });

  it('それ以外の文字（バックスラッシュ・全角）は素通し', () => {
    expect(escapeCell('C:\\temp')).toBe('C:\\temp');
    expect(escapeCell('項目 A')).toBe('項目 A');
  });
});

describe('formatSeparator（配置 4 種）', () => {
  it('none / left / center / right', () => {
    expect(formatSeparator(['none', 'left', 'center', 'right'])).toBe('| --- | :--- | :---: | ---: |');
  });

  it('1 列でも最小形', () => {
    expect(formatSeparator(['none'])).toBe('| --- |');
  });
});

describe('formatTable（正準形＝パディング無しの最小形）', () => {
  it('ヘッダ + 区切り + 本体（LF 区切り・末尾に改行を付けない）', () => {
    const model = Table.create([['項目', '内容'], ['a', 'b']], ['none', 'center']);
    expect(formatTable(model)).toBe('| 項目 | 内容 |\n| --- | :---: |\n| a | b |');
  });

  it('空セルは `|  |`（1 × 1 の新規表）', () => {
    expect(formatTable(Table.empty())).toBe('|  |\n| --- |');
  });

  it('列幅を揃えない（全角混在でも各行は最小形）', () => {
    const model = Table.create([['あ', 'b'], ['ccccc', 'd']], ['none', 'none']);
    expect(formatTable(model)).toBe('| あ | b |\n| --- | --- |\n| ccccc | d |');
  });

  it('セル内の `|` と改行はエスケープされる', () => {
    const model = Table.create([['a | b', '1\n2']], ['none', 'none']);
    expect(formatTable(model)).toBe('| a \\| b | 1<br>2 |\n| --- | --- |');
  });
});
