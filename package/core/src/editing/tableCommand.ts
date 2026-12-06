/**
 * 表の編集操作の名前（docs/functional-design.md の「操作の名前とコマンドの ID」）。
 * コマンドの ID と Webview とのメッセージの名前は変えず、editor が境界でこの名前へ変える。
 */

/** 操作の名前の一覧 */
export const TABLE_COMMANDS = [
  'insertColumnRight',
  'insertColumnLeft',
  'copyColumns',
  'pasteColumns',
  'cutColumns',
  'insertRowAbove',
  'insertRowBelow',
  'deleteRow',
  'alignLeft',
  'alignCenter',
  'alignRight',
  'clearColumns',
] as const;

/** 表の編集操作（12 種） */
export type TableCommand = (typeof TABLE_COMMANDS)[number];
