import type { CellPosition } from '@ted/core';
import type { WebviewToHost } from '../host/protocol';

/**
 * host へ送るメッセージの組み立て（DOM を使わない）。
 * メッセージの型は type-only import（zod を Webview のバンドルへ含めない）。
 */

/** カーソル（と列の範囲）のミラー。範囲があるときだけ selection を載せる */
export function cursorMessage(cursor: CellPosition, selection: number[] | undefined): WebviewToHost {
  return selection === undefined
    ? { type: 'cursor', row: cursor.row, column: cursor.column }
    : { type: 'cursor', row: cursor.row, column: cursor.column, selection };
}

/** セルの確定（Enter / Tab / 範囲の無いときの Delete / BackSpace による空にする） */
export function setCellMessage(position: CellPosition, value: string): WebviewToHost {
  return { type: 'setCell', row: position.row, column: position.column, value };
}

/** 貼り付け。HTML 形式（Word / Excel の <table>）が空なら載せない（TSV だけの貼り付け元） */
export function pasteMessage(position: CellPosition, text: string, html: string): WebviewToHost {
  return html === ''
    ? { type: 'paste', row: position.row, column: position.column, text }
    : { type: 'paste', row: position.row, column: position.column, text, html };
}
