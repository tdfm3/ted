import { TableError } from './tableError';

/**
 * 列の範囲（操作の対象として選んだ、1 つ以上の列）。
 * 列番号は整数にそろえ、昇順で重複が無い。空にはならない。
 * 列が表の中にあるかは、列の数を知っている Table が検査する（noSuchColumn）。
 */
export class ColumnSelection {
  readonly columns: readonly number[];

  private constructor(columns: readonly number[]) {
    this.columns = columns;
  }

  /** 列番号の並びから作る。空なら TableError('noSuchColumn') */
  static of(columns: readonly number[]): ColumnSelection {
    const normalized = [...new Set(columns.map((c) => Math.floor(c)))].sort((a, b) => a - b);
    if (normalized.length === 0) throw new TableError('noSuchColumn');
    return new ColumnSelection(normalized);
  }
}
