import { describe, expect, it } from 'vitest';
import { locateTables } from '../../src/document/locate';
import type { ExistingOrigin } from '../../src/document/origin';
import { relocate } from '../../src/document/relocate';

const TABLE = ['| a | b |', '| --- | --- |', '| 1 | 2 |'].join('\n');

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

describe('relocate（書き戻す表の再照合）', () => {
  it('同じ行に同じ内容があればそれを使う', () => {
    const text = ['# 見出し', '', TABLE].join('\n');
    const loc = relocate(text, originOf(text));
    expect(loc).not.toBeNull();
    expect(loc === null ? -1 : loc.startLine).toBe(2);
  });

  it('表の上に行が増えて行がずれても、内容が一意なら見つける', () => {
    const text = ['# 見出し', '', TABLE].join('\n');
    const origin = originOf(text);
    const moved = ['# 見出し', '', '段落を足した', '', TABLE].join('\n');
    const loc = relocate(moved, origin);
    expect(loc === null ? -1 : loc.startLine).toBe(4);
  });

  it('同じ内容の表が 2 つあると特定できず null', () => {
    const text = [TABLE, '', TABLE].join('\n');
    const origin = originOf(text);
    const moved = ['先頭に 1 行足す', '', TABLE, '', TABLE].join('\n');
    expect(relocate(moved, origin)).toBeNull();
  });

  it('表が消えていれば null', () => {
    const text = ['# 見出し', '', TABLE].join('\n');
    const origin = originOf(text);
    expect(relocate('# 見出し\n\n段落だけ', origin)).toBeNull();
  });

  it('表の中身がテキスト側で書き換えられていれば null', () => {
    const text = ['# 見出し', '', TABLE].join('\n');
    const origin = originOf(text);
    const edited = ['# 見出し', '', '| a | b |', '| --- | --- |', '| 1 | 9 |'].join('\n');
    expect(relocate(edited, origin)).toBeNull();
  });

  it('改行コードが違っても内容が同じなら見つける（LF 基準で比べる）', () => {
    const lf = ['# 見出し', '', TABLE].join('\n');
    const origin = originOf(lf);
    const crlf = ['# 見出し', '', ...TABLE.split('\n')].join('\r\n');
    expect(relocate(crlf, origin)).not.toBeNull();
  });
});
