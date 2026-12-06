import type { CellPosition } from '@ted/core';
import { dropWidthsOnColChange } from './colwidth';
import { allColumns, clampAnchor, selectionColumns } from './columnSelection';

/**
 * Webview の状態（用語集の「Webview の状態」）と、その変化。
 * DOM を使わない（vitest から直接確かめる）。DOM への反映は、呼ぶ側（受け口と DOM の部品）が行う。
 *
 * 列の範囲は 2 つの付け方で、どちらか一方だけ:
 * - selectionAnchor（Ctrl+M）: 起点と現在の列の間 = selectionColumns(anchor, cursor.column)
 * - allColumnsSelected（Ctrl+A）: 全列。起点の方式は区間しか表せず、カーソルを動かさずに全列を選ぶには状態が 1 つ要る
 * 解除の規則は両方同じ: Esc / セルのクリック / もう一度 Ctrl+M / 矢印での移動（全列は折りたたまれて移動だけ起きる）/
 * 列の数が変わる update（host も `EditSession` で同じ規則・AGENTS.md 規約 19）
 */

/** 列の幅のドラッグ中の情報 */
export interface ColumnResizing {
  /** ドラッグしている列 */
  readonly column: number;
  /** 押したときのポインタの x 座標 */
  readonly startX: number;
  /** 押したときの列の幅（拡大率 100% 換算） */
  readonly startWidth: number;
}

export interface WebviewState {
  /** 現在のセル */
  cursor: CellPosition;
  /** Ctrl+M の列の範囲の起点（列番号）。null なら起点なし。allColumnsSelected とは排他 */
  selectionAnchor: number | null;
  /** Ctrl+A の全列の範囲 */
  allColumnsSelected: boolean;
  /** 直前の update で見た列の数（列の数が変わる更新で範囲と列の幅を捨てるための比較用） */
  knownColumnCount: number;
  /** セルの編集中か */
  editing: boolean;
  /** 日本語入力の変換中か（変換候補の窓が出ると blur が飛ぶので、変換中は確定しない） */
  composing: boolean;
  /** 手動の列の幅（列番号 → 拡大率 100% 換算の外側の幅 px）。列の数が変わる update で捨てる */
  columnWidths: Map<number, number>;
  /** 一時的な拡大率。CSS 変数 --ted-zoom と同じ値 */
  zoom: number;
  /** 列の幅のドラッグ中の情報（null ならドラッグしていない） */
  resizing: ColumnResizing | null;
}

export function createState(): WebviewState {
  return {
    cursor: { row: 0, column: 0 },
    selectionAnchor: null,
    allColumnsSelected: false,
    knownColumnCount: 0,
    editing: false,
    composing: false,
    columnWidths: new Map(),
    zoom: 1,
    resizing: null,
  };
}

/** 列の範囲を付けているか（Ctrl+M の起点か Ctrl+A の全列） */
export function hasSelection(state: WebviewState): boolean {
  return state.selectionAnchor !== null || state.allColumnsSelected;
}

/** 列の範囲（Ctrl+A なら全列・Ctrl+M なら起点と現在の列の間・昇順）。範囲が無ければ undefined */
export function currentSelection(state: WebviewState, columnCount: number): number[] | undefined {
  if (state.allColumnsSelected) return allColumns(columnCount);
  return selectionColumns(state.selectionAnchor, state.cursor.column);
}

/** Ctrl+M: 範囲があれば解除（全列の範囲も解除）、無ければ現在の列を起点にする */
export function toggleSelection(state: WebviewState): void {
  if (hasSelection(state)) {
    resetSelection(state);
  } else {
    state.selectionAnchor = state.cursor.column;
  }
}

/** Ctrl+A: 全列を範囲にする（起点とは排他） */
export function selectAllColumns(state: WebviewState): void {
  state.selectionAnchor = null;
  state.allColumnsSelected = true;
}

/** 列の範囲を解除する（クリックなど。範囲が無くても呼んでよい） */
export function resetSelection(state: WebviewState): void {
  state.selectionAnchor = null;
  state.allColumnsSelected = false;
}

/** Esc: 列の範囲を解除する。範囲が無ければ何もしない。解除したら true */
export function clearSelection(state: WebviewState): boolean {
  if (!hasSelection(state)) return false;
  resetSelection(state);
  return true;
}

/** カーソルを表の中に収める。表が空（行か列が 0）なら null（カーソルを動かさない） */
export function clampCursor(position: CellPosition, size: { rows: number; cols: number }): CellPosition | null {
  if (size.rows === 0 || size.cols === 0) return null;
  return {
    row: Math.min(Math.max(position.row, 0), size.rows - 1),
    column: Math.min(Math.max(position.column, 0), size.cols - 1),
  };
}

/**
 * 矢印での移動先。全列の範囲（Ctrl+A）は折りたたむ（起点の範囲は据え置きで、移動に合わせて増減する）。
 * 表の中に収めるのは、移動を反映する側（clampCursor）
 */
export function moveBy(state: WebviewState, rows: number, columns: number): CellPosition {
  state.allColumnsSelected = false;
  return { row: state.cursor.row + rows, column: state.cursor.column + columns };
}

/**
 * host から update が届いたあとの状態の扱い。
 * 列の数が変わる更新（列の追加 / 切り取り / 貼り付け / 取り消し）では、列の範囲と手動の列の幅を捨てる（列番号がずれるため）。
 * host も EditSession が同じ規則で列の範囲を解除するので、送り直さなくても両側がそろう。
 * 列の幅を捨てたら widthsChanged が true（呼ぶ側が <style id="ted-colwidth"> を書き直す）
 */
export function afterGridUpdate(state: WebviewState, columnCount: number): { widthsChanged: boolean } {
  const kept = dropWidthsOnColChange(state.columnWidths, state.knownColumnCount, columnCount);
  const widthsChanged = kept.size !== state.columnWidths.size;
  if (widthsChanged) state.columnWidths = kept;
  if (columnCount !== state.knownColumnCount) {
    resetSelection(state);
    state.knownColumnCount = columnCount;
  }
  state.selectionAnchor = clampAnchor(state.selectionAnchor, columnCount);
  if (columnCount === 0) state.allColumnsSelected = false;
  return { widthsChanged };
}
