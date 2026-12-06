/**
 * 利用者が入れた文字列を、セルの値にする（改行は LF にそろえ、外側の空白を落とす。内部の改行は残す）。
 *
 * 表の操作のうち、利用者の値が入る入口（setCell / insertColumns / pasteBlock）は必ずこれを通す。
 * クリップボード由来の値は CRLF・単独 CR・前後の空白を含み、単独 CR は escapeCell にも検査にも掛からず、
 * Markdown の行の構造を壊したまま書き出され得るため。
 * 文書から読み込んだ値には使わない（開いて書き戻しただけで文書が変わるため）。
 */
export function normalizeCellValue(value: string): string {
  return value.replace(/\r\n?/g, '\n').trim();
}
