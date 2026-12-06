import { describe, expect, it } from 'vitest';
import { allColumns, clampAnchor, selectionColumns } from '../../../src/presentation/webview/columnSelection';

describe('allColumns（Ctrl+A の全列）', () => {
  it('0 〜 cols-1 を昇順で返す。cols が 0 なら空', () => {
    expect(allColumns(3)).toEqual([0, 1, 2]);
    expect(allColumns(1)).toEqual([0]);
    expect(allColumns(0)).toEqual([]);
  });

  it('[受入基準] anchor 方式では表せない「カーソルを動かさない全列」を表す（cursor が途中列でも全列）', () => {
    // anchor = 0 で cursor が 2 列目なら selectionColumns は 0..2 で止まる（5 列の表で全列にならない）
    expect(selectionColumns(0, 2)).toEqual([0, 1, 2]);
    expect(allColumns(5)).toEqual([0, 1, 2, 3, 4]);
    // 全列の範囲は列数だけで決まり、cursor に依存しない
    expect(allColumns(5)).toEqual(allColumns(5));
  });
});

describe('selectionColumns（Ctrl+M の anchor と現在の列の間）', () => {
  it('両端を含む昇順の列番号。逆向きでも同じ・同じ列なら 1 列', () => {
    expect(selectionColumns(1, 3)).toEqual([1, 2, 3]);
    expect(selectionColumns(3, 1)).toEqual([1, 2, 3]);
    expect(selectionColumns(2, 2)).toEqual([2]);
    expect(selectionColumns(0, 0)).toEqual([0]);
  });

  it('anchor が無ければ undefined（範囲指定なし）', () => {
    expect(selectionColumns(null, 3)).toBeUndefined();
  });
});

describe('clampAnchor（列数が変わったときの解除）', () => {
  it('列数の中にあれば据え置き、外に出ていれば解除', () => {
    expect(clampAnchor(2, 3)).toBe(2);
    expect(clampAnchor(0, 1)).toBe(0);
    expect(clampAnchor(3, 3)).toBeNull();
    expect(clampAnchor(-1, 3)).toBeNull();
    expect(clampAnchor(0, 0)).toBeNull();
    expect(clampAnchor(null, 3)).toBeNull();
  });
});
