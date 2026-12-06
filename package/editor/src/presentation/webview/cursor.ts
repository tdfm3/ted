import type { CellPosition } from '@ted/core';
import { cellEl, gridSize, type Context } from './dom';
import { positionInput } from './inputBox';
import { cursorMessage } from './outgoing';
import { clampCursor, clearSelection, currentSelection, moveBy, selectAllColumns, toggleSelection } from './state';

/**
 * カーソルと列の範囲の表示（ted-cursor・ted-range）と、host への伝達（cursor のミラー）。
 * 状態の変化そのものは state.ts、ここは DOM への反映と送信。
 */

/** 列の範囲（Ctrl+A なら全列・Ctrl+M なら起点と現在の列の間・昇順）。範囲指定なしは undefined */
export function selectionOnGrid(ctx: Context): number[] | undefined {
  return currentSelection(ctx.state, gridSize().cols);
}

export function applyHighlight(ctx: Context): void {
  document.querySelectorAll('.ted-cursor').forEach((el) => el.classList.remove('ted-cursor'));
  document.querySelectorAll('.ted-range').forEach((el) => el.classList.remove('ted-range'));
  const range = selectionOnGrid(ctx);
  if (range !== undefined) {
    for (const c of range) {
      document.querySelectorAll(`#ted-root [data-c="${c}"]`).forEach((el) => el.classList.add('ted-range'));
    }
  }
  cellEl(ctx.state.cursor)?.classList.add('ted-cursor');
}

/** カーソル（と列範囲）を host へミラーする。範囲があるときだけ selection を同梱する */
export function mirrorCursor(ctx: Context): void {
  ctx.post(cursorMessage(ctx.state.cursor, selectionOnGrid(ctx)));
}

/** カーソルを移す（host へミラーし、入力欄も追随させる）。表が空なら何もしない */
export function setCursor(ctx: Context, next: CellPosition, notify = true): void {
  const clamped = clampCursor(next, gridSize());
  if (clamped === null) return;
  ctx.state.cursor = clamped;
  applyHighlight(ctx);
  cellEl(ctx.state.cursor)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  positionInput(ctx);
  if (notify) mirrorCursor(ctx);
}

/** 矢印での移動。全列の範囲（Ctrl+A）は折りたたんで移動だけ起きる（起点の範囲は据え置きで増減する） */
export function move(ctx: Context, dr: number, dc: number): void {
  setCursor(ctx, moveBy(ctx.state, dr, dc));
}

/** Ctrl+M: 列の範囲指定の開始（起点 = 現在の列）/ 解除（全列の範囲も解除）。Webview 内で完結し、host へは cursor のミラーで伝える */
export function toggleSelectionOnGrid(ctx: Context): void {
  toggleSelection(ctx.state);
  applyHighlight(ctx);
  mirrorCursor(ctx);
}

/** Ctrl+A: 全列を範囲にする（起点とは排他）。Webview 内で完結し、host へは cursor のミラーで全列の selection を伝える */
export function selectAllOnGrid(ctx: Context): void {
  selectAllColumns(ctx.state);
  applyHighlight(ctx);
  mirrorCursor(ctx);
}

/** 列の範囲指定を解除する（Esc）。指定していなければ何もしない */
export function clearSelectionOnGrid(ctx: Context): void {
  if (!clearSelection(ctx.state)) return;
  applyHighlight(ctx);
  mirrorCursor(ctx);
}
