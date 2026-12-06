import type { Alignment } from '../table/alignment';
import type { CellPosition } from '../table/cellPosition';
import { ColumnSelection } from '../table/columnSelection';
import type { Table } from '../table/table';
import { TableError } from '../table/tableError';
import type { ColumnBuffer } from './columnBuffer';
import { reject, rejectionOf, type Rejection } from './rejection';
import type { TableCommand } from './tableCommand';

/** 取り消しの履歴の上限 */
export const UNDO_LIMIT = 200;

/** 取り消しの履歴の 1 件（その時点の表とカーソル） */
interface HistoryEntry {
  readonly table: Table;
  readonly cursor: CellPosition;
}

/** 操作の結果。applied の buffer は、列のコピーと切り取りでは新しい列バッファ、ほかの操作では受け取った列バッファ */
export type CommandResult =
  | { readonly kind: 'applied'; readonly session: EditSession; readonly buffer: ColumnBuffer }
  | Rejection;

/** 貼り付けの結果 */
export type PasteResult = { readonly kind: 'applied'; readonly session: EditSession } | Rejection;

/** 表の規則による拒否（TableError）を結果にする。それ以外の例外は想定していないので、そのまま投げる */
function attempt<T>(run: () => T): T | Rejection {
  try {
    return run();
  } catch (e) {
    if (e instanceof TableError) return rejectionOf(e);
    throw e;
  }
}

/** 配置のキーを押したときの次の配置。対象の列がすべて押したキーの配置なら既定へ戻し、1 列でも違えばその配置にそろえる */
function nextAlignment(current: readonly Alignment[], pressed: Alignment): Alignment {
  return current.length > 0 && current.every((a) => a === pressed) ? 'none' : pressed;
}

const PRESSED: Readonly<Record<'alignLeft' | 'alignCenter' | 'alignRight', Alignment>> = {
  alignLeft: 'left',
  alignCenter: 'center',
  alignRight: 'right',
};

/**
 * 編集セッション（集約）。いまの表、最後に書き戻した表、現在のセル、列の範囲、取り消しとやり直しの履歴を持つ。
 * 不変：操作は新しい編集セッションを返す。拒否は投げずに結果（Rejection）で返す。
 * 不変条件：カーソルは表の中にある。列の範囲の列は表の中にある。
 */
export class EditSession {
  /** いまの表 */
  readonly table: Table;
  /** 最後に書き戻した表（書き戻していない変更があるかの判定に使う） */
  readonly baseline: Table;
  /** 現在のセル */
  readonly cursor: CellPosition;
  /** 列の範囲（無いときは null） */
  readonly selection: ColumnSelection | null;
  /** 古い順。末尾が直前 */
  private readonly past: readonly HistoryEntry[];
  /** 末尾が次にやり直すもの */
  private readonly future: readonly HistoryEntry[];

  private constructor(
    table: Table,
    baseline: Table,
    cursor: CellPosition,
    selection: ColumnSelection | null,
    past: readonly HistoryEntry[],
    future: readonly HistoryEntry[]
  ) {
    this.table = table;
    this.baseline = baseline;
    this.cursor = cursor;
    this.selection = selection;
    this.past = past;
    this.future = future;
  }

  /** 表を開く。カーソルは左上、列の範囲は無し、基準の表は開いた表、履歴は空 */
  static open(table: Table): EditSession {
    return new EditSession(table, table, table.clamp({ row: 0, column: 0 }), null, [], []);
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  /** 書き戻していない変更があるか */
  get isDirty(): boolean {
    return !this.table.equals(this.baseline);
  }

  /** 行と列の構造操作、列操作、配置を適用する */
  apply(command: TableCommand, buffer: ColumnBuffer): CommandResult {
    return attempt(() => this.run(command, buffer));
  }

  /** セルの値を確定する。カーソルは動かさない */
  setCell(position: CellPosition, value: string): EditSession {
    return this.commit(this.table.setCell(position, value), this.cursor);
  }

  /** 位置を左上として、2 次元配列を上書きで貼り付ける。はみ出す分の行と列は足す */
  paste(position: CellPosition, block: readonly (readonly string[])[]): PasteResult {
    return attempt(() => {
      const at = this.table.clamp(position);
      return { kind: 'applied', session: this.commit(this.table.pasteBlock(at, block), at) } as const;
    });
  }

  /** カーソルと列の範囲を移す。カーソルは表の中に収め、列の範囲は表の中の列だけを残す（残りが無ければ解除） */
  moveCursor(position: CellPosition, columns: readonly number[] | null): EditSession {
    const count = this.table.columnCount;
    const inside = (columns ?? []).filter((c) => c >= 0 && c < count);
    const selection = inside.length > 0 ? ColumnSelection.of(inside) : null;
    return new EditSession(this.table, this.baseline, this.table.clamp(position), selection, this.past, this.future);
  }

  /** 取り消す。履歴が空なら自分を返す */
  undo(): EditSession {
    const previous = this.past[this.past.length - 1];
    if (previous === undefined) return this;
    return this.restore(previous, this.past.slice(0, -1), [...this.future, this.entry()]);
  }

  /** やり直す。履歴が空なら自分を返す */
  redo(): EditSession {
    const next = this.future[this.future.length - 1];
    if (next === undefined) return this;
    return this.restore(next, [...this.past, this.entry()], this.future.slice(0, -1));
  }

  /** 書き戻した。基準の表をいまの表にする */
  markSaved(): EditSession {
    return new EditSession(this.table, this.table, this.cursor, this.selection, this.past, this.future);
  }

  private run(command: TableCommand, buffer: ColumnBuffer): CommandResult {
    const { table, cursor } = this;
    const applied = (session: EditSession, next: ColumnBuffer = buffer): CommandResult => ({
      kind: 'applied',
      session,
      buffer: next,
    });
    switch (command) {
      case 'insertColumnRight':
      case 'insertColumnLeft': {
        const at = command === 'insertColumnRight' ? cursor.column + 1 : cursor.column;
        return applied(this.commit(table.insertEmptyColumn(at), { row: cursor.row, column: at }));
      }
      case 'copyColumns':
        return applied(this, table.extractColumns(this.target()));
      case 'pasteColumns': {
        if (buffer.length === 0) return reject('columnBufferEmpty');
        if (this.selection !== null) return reject('columnSelectionActive');
        const at = cursor.column;
        return applied(this.commit(table.insertColumns(at, buffer), { row: cursor.row, column: at }));
      }
      case 'cutColumns': {
        const target = this.target();
        const cut = table.extractColumns(target); // 無い列は、最後の列より先に拒否する
        const next = table.deleteColumns(target);
        return applied(this.commit(next, { row: cursor.row, column: Math.min(...target.columns) }), cut);
      }
      case 'insertRowAbove': {
        const at = Math.max(cursor.row, 1);
        return applied(this.commit(table.insertRow(at), { row: at, column: cursor.column }));
      }
      case 'insertRowBelow': {
        const at = cursor.row + 1;
        return applied(this.commit(table.insertRow(at), { row: at, column: cursor.column }));
      }
      case 'deleteRow':
        return applied(this.commit(table.deleteRow(cursor.row), cursor));
      case 'alignLeft':
      case 'alignCenter':
      case 'alignRight': {
        const target = this.target();
        const current = target.columns.map((c) => table.alignments[c] ?? 'none');
        const alignment = nextAlignment(current, PRESSED[command]);
        return applied(this.commit(table.setAlignment(target, alignment), cursor));
      }
      case 'clearColumns':
        return applied(this.commit(table.clearColumns(this.target()), cursor));
    }
  }

  /** 操作の対象の列。列の範囲があればその列、無ければ現在の列 */
  private target(): ColumnSelection {
    return this.selection ?? ColumnSelection.of([this.cursor.column]);
  }

  private entry(): HistoryEntry {
    return { table: this.table, cursor: this.cursor };
  }

  /** 列の数が変わる表に移るときは、列の範囲を解除する */
  private selectionFor(table: Table): ColumnSelection | null {
    return table.columnCount === this.table.columnCount ? this.selection : null;
  }

  /**
   * 操作の結果の表を受ける。表が変わったときだけ履歴に積み、やり直しの履歴を空にする。
   * 表が変わらないときは、カーソルを表の中に収めるだけ
   */
  private commit(table: Table, cursor: CellPosition): EditSession {
    if (this.table.equals(table)) {
      return new EditSession(this.table, this.baseline, table.clamp(cursor), this.selection, this.past, this.future);
    }
    const past = [...this.past, this.entry()].slice(-UNDO_LIMIT);
    return new EditSession(table, this.baseline, table.clamp(cursor), this.selectionFor(table), past, []);
  }

  /** 履歴の 1 件に戻す。カーソルは戻した先の表の中に収める */
  private restore(entry: HistoryEntry, past: readonly HistoryEntry[], future: readonly HistoryEntry[]): EditSession {
    return new EditSession(
      entry.table,
      this.baseline,
      entry.table.clamp(entry.cursor),
      this.selectionFor(entry.table),
      past,
      future
    );
  }
}
