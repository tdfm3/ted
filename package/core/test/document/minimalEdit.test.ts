import { describe, expect, it } from 'vitest';
import { computeMinimalEdit } from '../../src/document/minimalEdit';

describe('computeMinimalEdit（最小 1 範囲の置換）', () => {
  it('同じテキストなら null', () => {
    expect(computeMinimalEdit('abc', 'abc')).toBeNull();
    expect(computeMinimalEdit('', '')).toBeNull();
  });

  it('中ほどの 1 文字の違いだけを返す', () => {
    expect(computeMinimalEdit('abcdef', 'abXdef')).toEqual({ start: 2, end: 3, text: 'X' });
  });

  it('挿入は幅ゼロの範囲', () => {
    expect(computeMinimalEdit('ac', 'abc')).toEqual({ start: 1, end: 1, text: 'b' });
  });

  it('削除は空文字の置換', () => {
    expect(computeMinimalEdit('abc', 'ac')).toEqual({ start: 1, end: 2, text: '' });
  });

  it('表の 1 セルだけを直した差分は 1 行の中に収まる', () => {
    const before = '| a | b |\n| --- | --- |\n| 1 | 2 |';
    const after = '| a | b |\n| --- | --- |\n| 1 | X |';
    const edit = computeMinimalEdit(before, after)!;
    expect(before.slice(0, edit.start).includes('\n| 1 |')).toBe(true);
    expect(edit.text).toBe('X');
    expect(before.slice(0, edit.start) + edit.text + before.slice(edit.end)).toBe(after);
  });

  it('全面書き換えでも 1 範囲で表せる', () => {
    const edit = computeMinimalEdit('xxx', 'yyy')!;
    expect(edit).toEqual({ start: 0, end: 3, text: 'yyy' });
  });

  it('適用結果が新テキストと一致する（任意のケース）', () => {
    const pairs: [string, string][] = [
      ['', 'abc'],
      ['abc', ''],
      ['| a |\n| --- |', '| a |\n| --- |\n| b |'],
      ['あいう', 'あXう'],
    ];
    for (const [before, after] of pairs) {
      const edit = computeMinimalEdit(before, after);
      const applied = edit === null ? before : before.slice(0, edit.start) + edit.text + before.slice(edit.end);
      expect(applied).toBe(after);
    }
  });
});
