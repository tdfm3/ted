/** セルの位置。row = 0 が見出し行、column = 0 が列 A */
export interface CellPosition {
  readonly row: number;
  readonly column: number;
}

/** 列ラベル（0 → A … 25 → Z, 26 → AA, 701 → ZZ, 702 → AAA。Excel と同じ 26 進） */
export function columnLabel(column: number): string {
  let n = Math.floor(column) + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/** セル参照（`A1` 形式。検査の指摘の値と問題パネルで使う） */
export function cellRef(position: CellPosition): string {
  return `${columnLabel(position.column)}${position.row + 1}`;
}
