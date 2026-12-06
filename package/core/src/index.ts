/**
 * @ted/core — Markdown（GFM）パイプ表の検出・パース・正準形・編集・検査。
 * 純粋関数と不変の値だけ（I/O なし・依存なし）。VS Code 拡張と Webview の双方から使える。
 */

export { type Alignment } from './table/alignment';
export { cellRef, columnLabel, type CellPosition } from './table/cellPosition';
export { normalizeCellValue } from './table/cellValue';
export { type ColumnData } from './table/columnData';
export { ColumnSelection } from './table/columnSelection';
export { PASTE_MAX_COLS, PASTE_MAX_ROWS, Table } from './table/table';
export { TableError, type TableErrorCode, type TableErrorParams } from './table/tableError';
export { errorsOf, inspect, TED_RULES, type RuleId, type Severity, type TableIssue } from './table/inspection';

export { type ColumnBuffer } from './editing/columnBuffer';
export { EditSession, UNDO_LIMIT, type CommandResult, type PasteResult } from './editing/editSession';
export { type Rejection, type RejectionCode } from './editing/rejection';
export { TABLE_COMMANDS, type TableCommand } from './editing/tableCommand';

export {
  hasUnescapedPipe,
  isDelimiterRow,
  parseTableLines,
  splitRow,
  unescapeCell,
  type CellSpan,
} from './markdown/parse';

export { escapeCell, formatSeparator, formatTable } from './markdown/format';

export {
  cellRangeAt,
  findTableAtLine,
  locateTables,
  looksLikeUnsupportedTable,
  tableNumber,
  type TableLocation,
} from './document/locate';
export { newOrigin, originAt, shiftTracked, type LineChange, type Origin } from './document/origin';
export { relocate } from './document/relocate';
export { originAfterWriteBack, planWriteBack } from './document/writeBack';

export { fromTsv, toSingleCellText, toTsv } from './clipboard/tsv';

export { fromHtmlTable } from './clipboard/html';
