import type { CellPosition } from '@ted/core';
import { commitEdit, startEdit } from './cellEditor';
import { selectionOnGrid, setCursor } from './cursor';
import { byId, cellValue, type Context } from './dom';
import { focusInput } from './inputBox';
import { resetSelection } from './state';

/**
 * マウスの判定と受け口。判定の関数（leftClickAction・rightClickAction）は DOM を使わず、押した場所とその時の状態から
 * 何をするかを決める（vitest から直接確かめる）。押した場所は、受け口（installPointer）が DOM（closest と data-r / data-c）から
 * 読んで渡す。下部バーのボタンの受け口もここに置く。モジュールを読み込んだだけでは DOM に触れない。
 */

/** 押した場所 */
export type PointerTarget =
  | { readonly kind: 'cell'; readonly row: number; readonly column: number }
  | { readonly kind: 'columnLabel'; readonly column: number }
  | { readonly kind: 'rowLabel'; readonly row: number }
  | null;

/**
 * 押したあとに何をするか。moveTo は、編集中なら確定してから、resetSelection なら列の範囲を解除し、
 * カーソルを position へ移して、入力欄へフォーカスを戻す
 */
export type PointerAction =
  | { readonly kind: 'none' }
  | { readonly kind: 'moveTo'; readonly position: CellPosition; readonly resetSelection: boolean };

const NONE: PointerAction = { kind: 'none' };

/**
 * 左クリック（mousedown）。セルなら、列の範囲を解除してカーソルを移す。セルの外は何もしない
 */
export function leftClickAction(target: PointerTarget): PointerAction {
  if (target === null || target.kind !== 'cell') return NONE;
  return { kind: 'moveTo', position: { row: target.row, column: target.column }, resetSelection: true };
}

/**
 * 右クリック（mousedown の button 2）。VS Code の webview/context メニューが出る前にカーソルを移し、host のカーソルをその位置にする。
 * 押した列が今の列の範囲（Ctrl+M / Ctrl+A）の中なら何もしない（起点の方式では、範囲の中へカーソルを動かすと範囲が縮み、
 * 「範囲を選んでから右クリックで列を切り取る」が成り立たないため）。外なら左クリックと同じく範囲を解除して移す。
 * 行ラベルは行だけ移し、範囲は変えない（行の操作は範囲を見ない）
 */
export function rightClickAction(
  target: PointerTarget,
  cursor: CellPosition,
  selection: readonly number[] | undefined
): PointerAction {
  if (target === null) return NONE;
  switch (target.kind) {
    case 'cell':
      if (selection?.includes(target.column)) return NONE;
      return { kind: 'moveTo', position: { row: target.row, column: target.column }, resetSelection: true };
    case 'columnLabel':
      if (selection?.includes(target.column)) return NONE;
      return { kind: 'moveTo', position: { row: cursor.row, column: target.column }, resetSelection: true };
    case 'rowLabel':
      return { kind: 'moveTo', position: { row: target.row, column: cursor.column }, resetSelection: false };
  }
}

/** 押した場所を、セル・列ラベル・行ラベルのどれかとして読む（どれでもなければ null） */
function pointerTargetOf(target: Element | null): PointerTarget {
  const td = target?.closest<HTMLElement>('#ted-root td[data-r]');
  if (td) return { kind: 'cell', row: Number(td.dataset['r'] ?? '0'), column: Number(td.dataset['c'] ?? '0') };
  const thCol = target?.closest<HTMLElement>('#ted-root th.col[data-c]');
  if (thCol) return { kind: 'columnLabel', column: Number(thCol.dataset['c'] ?? '0') };
  const thRow = target?.closest<HTMLElement>('#ted-root th.row[data-r]');
  if (thRow) return { kind: 'rowLabel', row: Number(thRow.dataset['r'] ?? '0') };
  return null;
}

/** 判定に従ってカーソルを移す（編集中なら確定してから。必要なら列の範囲を解除する） */
function applyPointerAction(ctx: Context, action: PointerAction): void {
  if (action.kind === 'none') return;
  if (ctx.state.editing) commitEdit(ctx);
  if (action.resetSelection) resetSelection(ctx.state); // 解除は setCursor のミラーで host にも伝わる
  setCursor(ctx, action.position);
  focusInput();
}

/** マウスと下部バーの受け口（下部バーのボタンの click、mousedown、dblclick）を登録する */
export function installPointer(ctx: Context): void {
  byId('ted-save-close')?.addEventListener('click', () => {
    if (ctx.state.editing) commitEdit(ctx);
    ctx.post({ type: 'save', close: true });
    focusInput();
  });

  byId('ted-apply')?.addEventListener('click', () => {
    if (ctx.state.editing) commitEdit(ctx);
    ctx.post({ type: 'save', close: false });
    focusInput();
  });

  document.addEventListener('mousedown', (e) => {
    if (e.button === 2) {
      // 右クリック: VS Code の webview/context メニューが出る前にカーソルを移す。
      // 列の範囲は、範囲の中かを見るとき（セルと列ラベル）だけ求める（作業前と同じ回数）
      const target = pointerTargetOf(e.target as Element | null);
      const selection = target?.kind === 'rowLabel' || target === null ? undefined : selectionOnGrid(ctx);
      applyPointerAction(ctx, rightClickAction(target, ctx.state.cursor, selection));
      return;
    }
    // 左クリックはセルだけを見る（作業前と同じく closest は 1 回）
    const td = (e.target as Element | null)?.closest<HTMLElement>('#ted-root td[data-r]');
    applyPointerAction(
      ctx,
      leftClickAction(td ? { kind: 'cell', row: Number(td.dataset['r'] ?? '0'), column: Number(td.dataset['c'] ?? '0') } : null)
    );
  });

  document.addEventListener('dblclick', (e) => {
    const td = (e.target as Element | null)?.closest('#ted-root td[data-r]');
    if (!td) return;
    startEdit(ctx, cellValue(ctx.state.cursor));
  });
}
