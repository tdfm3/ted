import { TableError, type RejectionCode, type TableErrorParams } from '@ted/core';

/**
 * 利用者への通知（アプリケーションが出す）。文は持たず、ID と値（件数など）だけを持つ。
 * 文にするのは、表示する側の文言の対応表（presentation/host/messages.ts の messageText）。
 */

/** 手順の結果を表す ID（拒否の理由のコード以外の通知） */
export type ApplicationMessageId =
  // 列の操作
  | 'columnsCopied'
  | 'columnsPasted'
  | 'columnsCut'
  | 'columnsCleared'
  | 'allCellsCleared'
  // 取り消し・貼り付け
  | 'nothingToUndo'
  | 'nothingToRedo'
  | 'nothingToPaste'
  | 'blockPasted'
  | 'blockPastedAndGrown'
  // 表を開く
  | 'notMarkdown'
  | 'documentNotOpen'
  | 'unsupportedTable'
  // クリップボード
  | 'cellCopied'
  | 'columnsCopiedToClipboard'
  // パレットからの操作
  | 'busyEditing'
  // 書き戻し
  | 'hasErrors'
  | 'documentUnreadable'
  | 'originNotFound'
  | 'writeBackFailed'
  | 'noChange'
  | 'writtenBack'
  // 閉じるときの確認
  | 'unsavedChanges'
  // TableError でない例外（値 message をそのまま出す）
  | 'unexpectedError';

/** 通知の ID。拒否の理由のコードか、手順の結果の ID */
export type MessageId = RejectionCode | ApplicationMessageId;

/** 通知 1 件 */
export interface Message {
  readonly id: MessageId;
  readonly params?: TableErrorParams;
}

/** 操作の途中で受けた例外を、通知にする。TableError は理由のコードと値、それ以外は unexpectedError */
export function messageOfError(e: unknown): Message {
  if (e instanceof TableError) return { id: e.code, params: e.params };
  return { id: 'unexpectedError', params: { message: e instanceof Error ? e.message : String(e) } };
}
