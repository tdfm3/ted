import type { Alignment } from './alignment';
import type { CellPosition } from './cellPosition';
import { normalizeCellValue } from './cellValue';
import type { ColumnData } from './columnData';
import type { ColumnSelection } from './columnSelection';
import { TableError } from './tableError';

/** 貼り付け後の表の大きさの上限（Excel のシート全体を誤ってコピーしたときに、ビューが固まるのを防ぐ） */
export const PASTE_MAX_ROWS = 1000;
export const PASTE_MAX_COLS = 100;

type Rows = readonly (readonly string[])[];

/**
 * 表（集約）。行と列に並んだセルの値と、列ごとの配置を持つ。rows[0] が見出し行。
 *
 * 形の不変条件（create が生成のときに検査する）:
 * - 行は 1 行以上、列は 1 列以上
 * - すべての行が同じ列の数を持つ
 * - 配置の数は、列の数と同じ
 *
 * セルの値は検査も修正もしない。利用者が入れる値は、操作（setCell / insertColumns / pasteBlock）が
 * normalizeCellValue を通してから入れる。文書から読み込んだ値は直さない（開いて書き戻しただけで文書が変わるため）。
 *
 * 値は不変。操作は新しい Table を返す。規則に反する操作は TableError を投げる。
 */
export class Table {
  readonly rows: Rows;
  readonly alignments: readonly Alignment[];

  /** 中からだけ使う。rows と alignments は、形を満たす新しい配列であること */
  private constructor(rows: Rows, alignments: readonly Alignment[]) {
    this.rows = rows;
    this.alignments = alignments;
  }

  /** 形の不変条件を検査して作る。破っていれば TableError('invalidTable')。配列は複製して持つ */
  static create(rows: Rows, alignments: readonly Alignment[]): Table {
    const columns = alignments.length;
    if (rows.length === 0 || columns === 0 || rows.some((row) => row.length !== columns)) {
      throw new TableError('invalidTable');
    }
    return new Table(
      rows.map((row) => [...row]),
      [...alignments]
    );
  }

  /** 新しい表の初期値（空の 1 セル＝列 A・行 1 だけ） */
  static empty(): Table {
    return new Table([['']], ['none']);
  }

  /** 行数（見出し行を含む） */
  get rowCount(): number {
    return this.rows.length;
  }

  /** 列数 */
  get columnCount(): number {
    return this.alignments.length;
  }

  /** セルの値（表の外は空文字） */
  cellAt(position: CellPosition): string {
    return this.rows[position.row]?.[position.column] ?? '';
  }

  /** すべてのセルの値が、前後の空白を除くと空か（検査の TED001 と、列を空にしたあとの通知が使う） */
  get isEmpty(): boolean {
    return this.rows.every((row) => row.every((value) => value.trim() === ''));
  }

  /** 位置を表の中へ収める */
  clamp(position: CellPosition): CellPosition {
    const row = Math.min(Math.max(position.row, 0), this.rowCount - 1);
    const column = Math.min(Math.max(position.column, 0), this.columnCount - 1);
    return { row, column };
  }

  /** 値と配置がすべて等しいか（書き戻していない変更があるかの判定と、文書の中の表の同定に使う） */
  equals(other: Table): boolean {
    if (this.rows.length !== other.rows.length) return false;
    if (this.alignments.length !== other.alignments.length) return false;
    for (let i = 0; i < this.alignments.length; i++) {
      if (this.alignments[i] !== other.alignments[i]) return false;
    }
    for (let r = 0; r < this.rows.length; r++) {
      const x = this.rows[r]!;
      const y = other.rows[r]!;
      if (x.length !== y.length) return false;
      for (let c = 0; c < x.length; c++) {
        if (x[c] !== y[c]) return false;
      }
    }
    return true;
  }

  /** セルの値を設定する（位置は表の中へ収める。値は正規化する） */
  setCell(position: CellPosition, value: string): Table {
    const at = this.clamp(position);
    const rows = this.cloneRows();
    rows[at.row]![at.column] = normalizeCellValue(value);
    return new Table(rows, [...this.alignments]);
  }

  /**
   * 行を挿入する（at は 1〜行数。見出し行の上には入らないため 0 は 1 として扱う）。
   * at === 行数 なら末尾へ追加。
   */
  insertRow(at: number): Table {
    const index = Math.min(Math.max(Math.floor(at), 1), this.rowCount);
    const rows = this.cloneRows();
    rows.splice(index, 0, new Array<string>(this.columnCount).fill(''));
    return new Table(rows, [...this.alignments]);
  }

  /**
   * 複数の列を挿入する（列の貼り付け）。
   * at は 0〜列数（at === 列数 なら右端へ追加）。columns は at から順に並ぶ。値は正規化する。
   * 各列の行数が表と違えば拒否する（詰めも切り詰めもしない）。
   */
  insertColumns(at: number, columns: readonly ColumnData[]): Table {
    const rowCount = this.rowCount;
    for (const column of columns) {
      if (column.cells.length !== rowCount) {
        throw new TableError('rowCountMismatch', { sourceRows: column.cells.length, tableRows: rowCount });
      }
    }
    const index = Math.min(Math.max(Math.floor(at), 0), this.columnCount);
    const rows = this.cloneRows();
    const alignments: Alignment[] = [...this.alignments];
    columns.forEach((column, i) => {
      rows.forEach((row, r) => row.splice(index + i, 0, normalizeCellValue(column.cells[r] ?? '')));
      alignments.splice(index + i, 0, column.alignment);
    });
    return new Table(rows, alignments);
  }

  /** 空の列を 1 つ挿入する（at は 0〜列数。配置は既定）。insertColumns の 1 列の形 */
  insertEmptyColumn(at: number): Table {
    return this.insertColumns(at, [{ cells: new Array<string>(this.rowCount).fill(''), alignment: 'none' }]);
  }

  /**
   * ブロック貼り付け（Excel などのクリップボードから）。
   * at を左上として block を上書きする。はみ出す分だけ行と列を足す（新しい列の配置は既定）。
   * 値は正規化する。貼り付け後の大きさが上限を超えれば拒否する。block が空なら、表は変わらない。
   */
  pasteBlock(at: CellPosition, block: readonly (readonly string[])[]): Table {
    const origin = this.clamp(at);
    const blockRows = block.length;
    const blockCols = block.reduce((n, row) => Math.max(n, row.length), 0);
    if (blockRows === 0 || blockCols === 0) return new Table(this.cloneRows(), [...this.alignments]);
    const rowCount = Math.max(this.rowCount, origin.row + blockRows);
    const columnCount = Math.max(this.columnCount, origin.column + blockCols);
    if (rowCount > PASTE_MAX_ROWS || columnCount > PASTE_MAX_COLS) {
      throw new TableError('pasteTooLarge', { maxRows: PASTE_MAX_ROWS, maxColumns: PASTE_MAX_COLS });
    }
    const rows = this.cloneRows();
    for (const row of rows) while (row.length < columnCount) row.push('');
    while (rows.length < rowCount) rows.push(new Array<string>(columnCount).fill(''));
    const alignments: Alignment[] = [...this.alignments];
    while (alignments.length < columnCount) alignments.push('none');
    block.forEach((blockRow, i) => {
      const target = rows[origin.row + i]!;
      for (let j = 0; j < blockCols; j++) target[origin.column + j] = normalizeCellValue(blockRow[j] ?? '');
    });
    return new Table(rows, alignments);
  }

  /** 列を取り出す（列のコピー）。配置も一緒に運ぶ。表は変えない。無い列は拒否する */
  extractColumns(selection: ColumnSelection): ColumnData[] {
    return this.columnsOf(selection).map((c) => ({
      cells: this.rows.map((row) => row[c] ?? ''),
      alignment: this.alignments[c] ?? 'none',
    }));
  }

  /** 行を削除する（見出し行は削除できない） */
  deleteRow(row: number): Table {
    if (row <= 0) throw new TableError('headerRowNotDeletable');
    if (row >= this.rowCount) throw new TableError('noSuchRow');
    const rows = this.cloneRows();
    rows.splice(row, 1);
    return new Table(rows, [...this.alignments]);
  }

  /**
   * 列を削除する。すべての列を指定すると拒否する（最後の 1 列は削除できない）。
   * 利用者の「列の切り取り」は、extractColumns のあとにこれを呼ぶ。
   */
  deleteColumns(selection: ColumnSelection): Table {
    if (this.columnCount <= 1) throw new TableError('lastColumnNotDeletable');
    const targets = this.columnsOf(selection);
    if (targets.length >= this.columnCount) throw new TableError('lastColumnNotDeletable');
    const drop = new Set(targets);
    const rows = this.rows.map((row) => row.filter((_, c) => !drop.has(c)));
    const alignments = this.alignments.filter((_, c) => !drop.has(c));
    return new Table(rows, alignments);
  }

  /** 列の配置をそろえる。既定へ戻すかの判定は呼び出し側（配置の切り替えの規則）。無い列は拒否する */
  setAlignment(selection: ColumnSelection, alignment: Alignment): Table {
    const targets = this.columnsOf(selection);
    const alignments: Alignment[] = [...this.alignments];
    for (const c of targets) alignments[c] = alignment;
    return new Table(this.cloneRows(), alignments);
  }

  /** 列のセルをまとめて空にする（見出し行を含む）。列そのものと配置は残す。無い列は拒否する */
  clearColumns(selection: ColumnSelection): Table {
    const targets = new Set(this.columnsOf(selection));
    const rows = this.rows.map((row) => row.map((value, c) => (targets.has(c) ? '' : value)));
    return new Table(rows, [...this.alignments]);
  }

  /** 列の範囲が、表の中の列だけかを検査して、列番号の並びを返す */
  private columnsOf(selection: ColumnSelection): number[] {
    const n = this.columnCount;
    for (const c of selection.columns) {
      if (c < 0 || c >= n) throw new TableError('noSuchColumn');
    }
    return [...selection.columns];
  }

  private cloneRows(): string[][] {
    return this.rows.map((row) => [...row]);
  }
}
