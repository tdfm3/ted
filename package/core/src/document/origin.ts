/**
 * 開いた表の出どころと、文書の変更への追随（純粋関数）。
 *
 * 表ビューを開いている間、対象の表は「行の範囲 + 元のテキスト（raw）+ 内容（table）」で覚える。
 * 文書の側が編集されたら shiftTracked で行番号を追随させ、書き戻す直前に relocate で再照合する。
 */

import type { Table } from '../table/table';
import type { TableLocation } from './locate';

/** 既存の表を編集している状態（位置・元のテキスト・内容） */
export interface ExistingOrigin {
  readonly kind: 'existing';
  readonly startLine: number;
  readonly endLine: number;
  readonly raw: string;
  /** 文書の側にあるはずの表の内容（体裁が整形の拡張で変わっても同定できるようにする） */
  readonly table: Table;
}

/** まだ文書に無い新しい表（カーソルのある行へ挿入する） */
export interface NewOrigin {
  readonly kind: 'new';
  readonly line: number;
}

export type Origin = ExistingOrigin | NewOrigin;

/**
 * 文書の中で見つけた表から、既存の表の出どころを作る。
 * 位置と元のテキストは location から、内容は table から取る。
 * 開くときは見つけた表の内容を、文書から取り直すときは覚えていた内容を渡す
 * （取り直しで内容を差し替えない。書き戻した内容で同定し続けるため）。
 */
export function originAt(location: TableLocation, table: Table): ExistingOrigin {
  return { kind: 'existing', startLine: location.startLine, endLine: location.endLine, raw: location.raw, table };
}

/** まだ文書に無い新しい表の出どころを作る（line は挿入する行） */
export function newOrigin(line: number): NewOrigin {
  return { kind: 'new', line };
}

/** 文書の側の変更 1 つ（変更前の座標の行の範囲と、増えた行数。減ったときは負） */
export interface LineChange {
  readonly startLine: number;
  readonly endLine: number;
  readonly addedLines: number;
}

/**
 * 追跡している出どころを、文書の側の変更へ追随させる。
 * 表より上の変更は行の差の分だけずらし、表に重なる変更は conflict にする
 * （書き戻すときに relocate で再照合するため、ここでは表示上の注意にとどめる）。
 * 新しい表の出どころは、文書に表が無いので変えない。
 */
export function shiftTracked(origin: Origin, change: LineChange): { origin: Origin; conflict: boolean } {
  if (origin.kind === 'new') return { origin, conflict: false };
  if (change.endLine < origin.startLine) {
    return {
      origin: {
        ...origin,
        startLine: origin.startLine + change.addedLines,
        endLine: origin.endLine + change.addedLines,
      },
      conflict: false,
    };
  }
  if (change.startLine > origin.endLine) {
    return { origin, conflict: false };
  }
  return { origin, conflict: true };
}
