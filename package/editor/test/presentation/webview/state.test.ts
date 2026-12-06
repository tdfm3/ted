import { describe, expect, it } from 'vitest';
import {
  afterGridUpdate,
  clampCursor,
  clearSelection,
  createState,
  currentSelection,
  hasSelection,
  moveBy,
  resetSelection,
  selectAllColumns,
  toggleSelection,
  type WebviewState,
} from '../../../src/presentation/webview/state';

/** 3 行 × 4 列の表を開いたあとの状態（カーソルは B2） */
function opened(): WebviewState {
  const state = createState();
  state.knownColumnCount = 4;
  state.cursor = { row: 1, column: 1 };
  return state;
}

describe('createState（開いた直後の状態）', () => {
  it('カーソルは A1、範囲なし、編集していない、拡大率 1、列の幅は空', () => {
    const state = createState();
    expect(state.cursor).toEqual({ row: 0, column: 0 });
    expect(hasSelection(state)).toBe(false);
    expect(state.editing).toBe(false);
    expect(state.composing).toBe(false);
    expect(state.zoom).toBe(1);
    expect(state.columnWidths.size).toBe(0);
    expect(state.resizing).toBeNull();
    expect(state.knownColumnCount).toBe(0);
  });
});

describe('列の範囲の付け方と解除', () => {
  it('Ctrl+M で現在の列が起点になり、もう一度押すと解除される', () => {
    const state = opened();
    toggleSelection(state);
    expect(state.selectionAnchor).toBe(1);
    expect(currentSelection(state, 4)).toEqual([1]);
    toggleSelection(state);
    expect(hasSelection(state)).toBe(false);
    expect(currentSelection(state, 4)).toBeUndefined();
  });

  it('起点を付けたあとにカーソルが動くと、起点と現在の列の間が範囲になる', () => {
    const state = opened();
    toggleSelection(state);
    state.cursor = { row: 1, column: 3 };
    expect(currentSelection(state, 4)).toEqual([1, 2, 3]);
  });

  it('Ctrl+A は起点を捨てて全列にする', () => {
    const state = opened();
    toggleSelection(state);
    selectAllColumns(state);
    expect(state.selectionAnchor).toBeNull();
    expect(state.allColumnsSelected).toBe(true);
    expect(currentSelection(state, 4)).toEqual([0, 1, 2, 3]);
  });

  it('全列の範囲は、列が 0 でも空の並びを返す（範囲の有無の判定は hasSelection と同じになる）', () => {
    const state = createState();
    selectAllColumns(state);
    expect(currentSelection(state, 0)).toEqual([]);
    expect(hasSelection(state)).toBe(true);
  });

  it('全列の範囲で Ctrl+M を押すと、範囲が解除される（起点は付かない）', () => {
    const state = opened();
    selectAllColumns(state);
    toggleSelection(state);
    expect(hasSelection(state)).toBe(false);
  });

  it('Esc は範囲を解除して true を返し、範囲が無ければ何もせず false を返す', () => {
    const state = opened();
    toggleSelection(state);
    expect(clearSelection(state)).toBe(true);
    expect(hasSelection(state)).toBe(false);
    expect(clearSelection(state)).toBe(false);
  });

  it('クリックは起点も全列も解除する', () => {
    const state = opened();
    selectAllColumns(state);
    resetSelection(state);
    expect(hasSelection(state)).toBe(false);
  });
});

describe('moveBy（矢印での移動先）', () => {
  it('全列の範囲はたたまれ、移動先は今の位置からのずれになる', () => {
    const state = opened();
    selectAllColumns(state);
    expect(moveBy(state, 0, 1)).toEqual({ row: 1, column: 2 });
    expect(state.allColumnsSelected).toBe(false);
  });

  it('起点の範囲は残る（移動に合わせて範囲が増減する）', () => {
    const state = opened();
    toggleSelection(state);
    moveBy(state, 0, 1);
    expect(state.selectionAnchor).toBe(1);
  });

  it('表の外への移動先もそのまま返す（収めるのは clampCursor）', () => {
    const state = opened();
    expect(moveBy(state, -5, -5)).toEqual({ row: -4, column: -4 });
  });
});

describe('clampCursor（カーソルを表の中に収める）', () => {
  it('表の外の位置は、いちばん近い端のセルになる', () => {
    expect(clampCursor({ row: -1, column: 9 }, { rows: 3, cols: 4 })).toEqual({ row: 0, column: 3 });
    expect(clampCursor({ row: 7, column: -2 }, { rows: 3, cols: 4 })).toEqual({ row: 2, column: 0 });
  });

  it('表の中の位置は変わらない', () => {
    expect(clampCursor({ row: 2, column: 3 }, { rows: 3, cols: 4 })).toEqual({ row: 2, column: 3 });
  });

  it('表が空（行か列が 0）なら null（カーソルを動かさない）', () => {
    expect(clampCursor({ row: 0, column: 0 }, { rows: 0, cols: 4 })).toBeNull();
    expect(clampCursor({ row: 0, column: 0 }, { rows: 3, cols: 0 })).toBeNull();
  });
});

describe('afterGridUpdate（host から update が届いたあと）', () => {
  it('列の数が同じなら、範囲も列の幅も残る', () => {
    const state = opened();
    toggleSelection(state);
    state.columnWidths.set(2, 120);
    expect(afterGridUpdate(state, 4)).toEqual({ widthsChanged: false });
    expect(state.selectionAnchor).toBe(1);
    expect(state.columnWidths.get(2)).toBe(120);
  });

  it('列の数が変わると、範囲と列の幅を捨て、列の数を覚え直す', () => {
    const state = opened();
    selectAllColumns(state);
    state.columnWidths.set(2, 120);
    expect(afterGridUpdate(state, 5)).toEqual({ widthsChanged: true });
    expect(hasSelection(state)).toBe(false);
    expect(state.columnWidths.size).toBe(0);
    expect(state.knownColumnCount).toBe(5);
  });

  it('列の数が変わっても列の幅が無ければ、書き直しは要らない', () => {
    const state = opened();
    expect(afterGridUpdate(state, 3)).toEqual({ widthsChanged: false });
  });

  it('起点が列の数の外なら捨てる（列の数が同じでも）', () => {
    const state = opened();
    state.selectionAnchor = 6;
    afterGridUpdate(state, 4);
    expect(state.selectionAnchor).toBeNull();
  });

  it('列が 0 なら全列の範囲も解除する', () => {
    const state = createState();
    state.allColumnsSelected = true;
    afterGridUpdate(state, 0);
    expect(state.allColumnsSelected).toBe(false);
  });
});
