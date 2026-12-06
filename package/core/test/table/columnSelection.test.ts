import { describe, expect, it } from 'vitest';
import { ColumnSelection } from '../../src/table/columnSelection';
import { TableError } from '../../src/table/tableError';

describe('ColumnSelection.of（列の範囲）', () => {
  it('列番号を昇順にし、重複を除く', () => {
    expect(ColumnSelection.of([2, 0, 2]).columns).toEqual([0, 2]);
  });

  it('列番号を整数にそろえる（小数は切り捨て）', () => {
    expect(ColumnSelection.of([1.7, 0.2]).columns).toEqual([0, 1]);
  });

  it('表の外の列番号も、そのまま持つ（表の中かどうかは Table が検査する）', () => {
    expect(ColumnSelection.of([-1, 99]).columns).toEqual([-1, 99]);
  });

  it('空の範囲は作れない（noSuchColumn）', () => {
    let caught: unknown = undefined;
    try {
      ColumnSelection.of([]);
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(TableError);
    expect((caught as TableError).code).toBe('noSuchColumn');
  });

  it('渡した配列をあとで書き換えても、範囲は変わらない', () => {
    const input = [1, 2];
    const selection = ColumnSelection.of(input);
    input[0] = 5;
    expect(selection.columns).toEqual([1, 2]);
  });
});
