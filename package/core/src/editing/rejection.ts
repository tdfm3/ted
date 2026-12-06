import type { TableError, TableErrorCode, TableErrorParams } from '../table/tableError';

/**
 * 編集セッションが操作を受け付けなかった理由。
 * 表の規則による拒否（TableErrorCode）に、編集セッションの規則による拒否を足したもの。
 * 文言は持たない（表示する側の対応表が決める）。
 */
export type RejectionCode =
  | TableErrorCode
  /** 列の範囲があるときは、列を貼り付けない */
  | 'columnSelectionActive'
  /** 列バッファが空のときは、列を貼り付けない */
  | 'columnBufferEmpty';

/** 拒否の結果。編集セッションは変わらない */
export interface Rejection {
  readonly kind: 'rejected';
  readonly reason: RejectionCode;
  readonly params: TableErrorParams;
}

/** 理由のコードから拒否の結果を作る */
export function reject(reason: RejectionCode, params: TableErrorParams = {}): Rejection {
  return { kind: 'rejected', reason, params };
}

/** 表が投げた TableError を、拒否の結果にする */
export function rejectionOf(error: TableError): Rejection {
  return reject(error.code, error.params);
}
