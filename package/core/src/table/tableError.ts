/**
 * 表の規則による拒否の理由。
 * ドメインは文言を持たないため、理由はコードと、文言に埋める値（params）で伝える。
 * 利用者に見せる文は、表示する側（editor の対応表）が決める。
 */

/** 拒否の理由のコード（docs/glossary.md の「TableError」） */
export type TableErrorCode =
  | 'headerRowNotDeletable'
  | 'lastColumnNotDeletable'
  | 'rowCountMismatch'
  | 'pasteTooLarge'
  | 'noSuchColumn'
  | 'noSuchRow'
  | 'invalidTable';

/** 文言に埋める値 */
export type TableErrorParams = Readonly<Record<string, string | number>>;

/** 表の規則に反する操作をしたときに、表が投げる例外。message はコード（利用者向けの文ではない） */
export class TableError extends Error {
  readonly code: TableErrorCode;
  readonly params: TableErrorParams;

  constructor(code: TableErrorCode, params: TableErrorParams = {}) {
    super(code);
    this.name = 'TableError';
    this.code = code;
    this.params = params;
  }
}
