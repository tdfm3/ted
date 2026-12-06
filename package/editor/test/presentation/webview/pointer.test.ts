import { describe, expect, it } from 'vitest';
import { leftClickAction, rightClickAction } from '../../../src/presentation/webview/pointer';

const cursor = { row: 1, column: 1 };

describe('leftClickAction（左クリック）', () => {
  it('セルを押すと、列の範囲を解除してそのセルへ移る', () => {
    expect(leftClickAction({ kind: 'cell', row: 2, column: 3 })).toEqual({
      kind: 'moveTo',
      position: { row: 2, column: 3 },
      resetSelection: true,
    });
  });

  it('列ラベル・行ラベル・格子の外を押しても、何もしない', () => {
    expect(leftClickAction({ kind: 'columnLabel', column: 2 })).toEqual({ kind: 'none' });
    expect(leftClickAction({ kind: 'rowLabel', row: 2 })).toEqual({ kind: 'none' });
    expect(leftClickAction(null)).toEqual({ kind: 'none' });
  });
});

describe('rightClickAction（右クリック）', () => {
  it('範囲の中のセルを押しても、何もしない（範囲を保ったまま右クリックのメニューを出す）', () => {
    expect(rightClickAction({ kind: 'cell', row: 0, column: 2 }, cursor, [1, 2, 3])).toEqual({ kind: 'none' });
  });

  it('範囲の外のセルを押すと、範囲を解除してそのセルへ移る', () => {
    expect(rightClickAction({ kind: 'cell', row: 0, column: 0 }, cursor, [1, 2, 3])).toEqual({
      kind: 'moveTo',
      position: { row: 0, column: 0 },
      resetSelection: true,
    });
  });

  it('範囲が無ければ、押したセルへ移る', () => {
    expect(rightClickAction({ kind: 'cell', row: 2, column: 2 }, cursor, undefined)).toEqual({
      kind: 'moveTo',
      position: { row: 2, column: 2 },
      resetSelection: true,
    });
  });

  it('範囲の中の列ラベルを押しても、何もしない', () => {
    expect(rightClickAction({ kind: 'columnLabel', column: 3 }, cursor, [1, 2, 3])).toEqual({ kind: 'none' });
  });

  it('範囲の外の列ラベルを押すと、範囲を解除し、行はそのままで列だけ移る', () => {
    expect(rightClickAction({ kind: 'columnLabel', column: 0 }, cursor, [2, 3])).toEqual({
      kind: 'moveTo',
      position: { row: 1, column: 0 },
      resetSelection: true,
    });
  });

  it('行ラベルを押すと、列はそのままで行だけ移り、範囲は変えない', () => {
    expect(rightClickAction({ kind: 'rowLabel', row: 2 }, cursor, [0, 1, 2])).toEqual({
      kind: 'moveTo',
      position: { row: 2, column: 1 },
      resetSelection: false,
    });
  });

  it('格子の外を押しても、何もしない', () => {
    expect(rightClickAction(null, cursor, undefined)).toEqual({ kind: 'none' });
  });
});
