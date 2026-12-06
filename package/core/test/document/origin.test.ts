import { describe, expect, it } from 'vitest';
import { locateTables } from '../../src/document/locate';
import { newOrigin, originAt, shiftTracked, type ExistingOrigin, type LineChange } from '../../src/document/origin';

const TABLE = ['| a | b |', '| --- | --- |', '| 1 | 2 |'].join('\n');
const TRACKED = locateTables(TABLE)[0]!;

/** startLine から endLine までにある既存の表の出どころ */
function tracked(startLine: number, endLine: number): ExistingOrigin {
  return { kind: 'existing', startLine, endLine, raw: TRACKED.raw, table: TRACKED.table };
}

/** 出どころを追随させ、行の範囲と衝突の有無だけを返す（元の shiftTracked(startLine, endLine, change) と同じ形） */
function shift(
  startLine: number,
  endLine: number,
  change: LineChange
): { startLine: number; endLine: number; conflict: boolean } {
  const result = shiftTracked(tracked(startLine, endLine), change);
  if (result.origin.kind !== 'existing') throw new Error('既存の表の出どころのはず');
  return { startLine: result.origin.startLine, endLine: result.origin.endLine, conflict: result.conflict };
}

describe('shiftTracked（文書側の変更への追随）', () => {
  it('表より上で行が増えたぶんだけ下へずれる', () => {
    expect(shift(10, 12, { startLine: 2, endLine: 2, addedLines: 3 })).toEqual({
      startLine: 13,
      endLine: 15,
      conflict: false,
    });
  });

  it('表より上で行が減れば上へずれる', () => {
    expect(shift(10, 12, { startLine: 0, endLine: 4, addedLines: -2 })).toEqual({
      startLine: 8,
      endLine: 10,
      conflict: false,
    });
  });

  it('表より下の変更では動かない', () => {
    expect(shift(10, 12, { startLine: 13, endLine: 20, addedLines: 5 })).toEqual({
      startLine: 10,
      endLine: 12,
      conflict: false,
    });
  });

  it('表に重なる変更は conflict（位置は動かさない）', () => {
    expect(shift(10, 12, { startLine: 11, endLine: 11, addedLines: 0 }).conflict).toBe(true);
    expect(shift(10, 12, { startLine: 0, endLine: 10, addedLines: 0 }).conflict).toBe(true);
    expect(shift(10, 12, { startLine: 12, endLine: 30, addedLines: 0 }).conflict).toBe(true);
  });

  it('境界（すぐ上・すぐ下）は conflict にしない', () => {
    expect(shift(10, 12, { startLine: 9, endLine: 9, addedLines: 1 })).toEqual({
      startLine: 11,
      endLine: 13,
      conflict: false,
    });
    expect(shift(10, 12, { startLine: 13, endLine: 13, addedLines: 1 }).conflict).toBe(false);
  });
});

describe('shiftTracked（出どころの持ち越し）', () => {
  it('行をずらしても、元のテキストと内容は持ち越す', () => {
    const origin = tracked(10, 12);
    const result = shiftTracked(origin, { startLine: 2, endLine: 2, addedLines: 3 });
    expect(result.origin).toEqual({ ...origin, startLine: 13, endLine: 15 });
    if (result.origin.kind !== 'existing') throw new Error('既存の表の出どころのはず');
    expect(result.origin.raw).toBe(origin.raw);
    expect(result.origin.table).toBe(origin.table);
  });

  it('動かないときは、同じ出どころを返す', () => {
    const origin = tracked(10, 12);
    expect(shiftTracked(origin, { startLine: 13, endLine: 20, addedLines: 5 }).origin).toBe(origin);
    expect(shiftTracked(origin, { startLine: 11, endLine: 11, addedLines: 0 }).origin).toBe(origin);
  });

  it('新しい表の出どころは変えず、衝突にもしない', () => {
    const origin = { kind: 'new', line: 5 } as const;
    expect(shiftTracked(origin, { startLine: 0, endLine: 0, addedLines: 3 })).toEqual({ origin, conflict: false });
    expect(shiftTracked(origin, { startLine: 5, endLine: 5, addedLines: 0 })).toEqual({ origin, conflict: false });
  });

  it('出どころの欄は書き換えられない（型）', () => {
    const origin = tracked(10, 12);
    // @ts-expect-error readonly
    origin.startLine = 0;
    // @ts-expect-error readonly
    origin.table = TRACKED.table;
    const change: LineChange = { startLine: 0, endLine: 0, addedLines: 1 };
    // @ts-expect-error readonly
    change.addedLines = 2;
    const loc = locateTables(TABLE)[0]!;
    // @ts-expect-error readonly
    loc.raw = '';
    // @ts-expect-error readonly
    loc.spans[0] = [];
  });
});

describe('originAt（見つけた表から出どころを作る）', () => {
  it('位置と元のテキストは場所から、内容は引数から取る', () => {
    const text = ['# 見出し', '', TABLE].join('\n');
    const location = locateTables(text)[0]!;
    const other = locateTables(['| x |', '| --- |'].join('\n'))[0]!.table;
    expect(originAt(location, other)).toEqual({
      kind: 'existing',
      startLine: 2,
      endLine: 4,
      raw: TABLE,
      table: other,
    });
    expect(originAt(location, other).table).toBe(other);
  });

  it('開くときは、見つけた表の内容をそのまま使う', () => {
    const location = locateTables(TABLE)[0]!;
    expect(originAt(location, location.table).table).toBe(location.table);
  });
});

describe('newOrigin（新しい表の出どころ）', () => {
  it('挿入する行だけを持つ', () => {
    expect(newOrigin(5)).toEqual({ kind: 'new', line: 5 });
  });
});
