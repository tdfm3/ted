import type { CellPosition, Table, TableIssue } from '@ted/core';
import type { Message } from './notification';

/**
 * ポート（アプリケーションが定義し、インフラストラクチャのアダプタが VS Code の API で実装する）。
 * アプリケーションは、外の世界とこのインターフェースを通してだけやり取りする。テストでは、ポートだけを偽物にする。
 * 言葉は docs/glossary.md の「ポートの種類」。
 */

/** 文書を指す値。中身は URI の文字列。アプリケーションは中を解釈しない */
export type DocumentRef = string & { readonly __brand: 'DocumentRef' };

/** 開いているビューを指す値。文書と出どころから作る（同じ表を二重に開かないための鍵）。新しい表を書き戻すと付け替わる */
export type ViewId = string & { readonly __brand: 'ViewId' };

/** 読んだ文書 */
export interface DocumentSnapshot {
  readonly text: string;
  /** 文書の改行の文字（書き戻す表の行の区切りに使う） */
  readonly eol: string;
  /** 書き戻す前に未保存の変更が無い（無題でもない）。書き戻したあとに保存するかを決める */
  readonly isClean: boolean;
}

/** アクティブなエディタのカーソル */
export interface ActiveCursor {
  readonly document: DocumentRef;
  readonly line: number;
  readonly isMarkdown: boolean;
}

/** 書き戻していない変更があるまま閉じたときの、利用者の選択 */
export type UnsavedChoice = 'writeBack' | 'discard' | 'return';

/** 文書の中の位置が付いた指摘（問題パネルに出すため、セルの位置を文書の行と桁に直したもの） */
export interface LocatedIssue {
  readonly issue: TableIssue;
  readonly line: number;
  readonly startColumn: number;
  readonly endColumn: number;
}

export interface DocumentPort {
  /** アクティブなエディタのカーソル。エディタが無ければ undefined */
  activeCursor(): ActiveCursor | undefined;
  /** すでに開いている文書のテキスト。開いていなければ undefined（表を開く入口。同期） */
  peek(document: DocumentRef): string | undefined;
  /** 文書を開いて読む。開けなければ undefined */
  read(document: DocumentRef): Promise<DocumentSnapshot | undefined>;
  /** テキストの範囲（文字の位置）を置き換える。失敗したら false */
  replace(document: DocumentRef, start: number, end: number, text: string): Promise<boolean>;
  save(document: DocumentRef): Promise<void>;
}

export interface ClipboardPort {
  writeText(text: string): Promise<void>;
  readText(): Promise<string>;
}

export interface NotifierPort {
  /** 状態バー */
  status(message: Message): void;
  /** ビューの中のトースト。ビューが無ければ、VS Code の警告のメッセージ */
  toast(view: ViewId, message: Message): void;
  /** 書き戻していない変更があるまま閉じたときの確認。選ばずに閉じたら 'return' */
  confirmUnsaved(): Promise<UnsavedChoice>;
}

export interface DiagnosticsPort {
  publish(document: DocumentRef, view: ViewId, issues: readonly LocatedIssue[]): void;
  clear(document: DocumentRef, view: ViewId): void;
}

export interface ViewPort {
  /** パネルを作り、外殻と格子を描く。題名は文書の名前と表の番号から作る */
  open(view: ViewId, document: DocumentRef, tableNumber: number, table: Table): void;
  /** 開いているパネルを前に出す */
  reveal(view: ViewId): void;
  render(view: ViewId, table: Table, issues: readonly TableIssue[], highlight: boolean, cursor: CellPosition): void;
  /** Webview のセルの編集を確定させる（ビューが非アクティブになったとき） */
  endEdit(view: ViewId): void;
  close(view: ViewId): void;
  /** 鍵を付け替える（新しい表を書き戻して、出どころが既存の表になったとき） */
  rekey(from: ViewId, to: ViewId): void;
  /** いずれかのビューでセルを編集中か（VS Code の when 句の ted.editing） */
  setEditing(active: boolean): void;
  /** 開いているビューの一覧が変わった（CodeLens の文言を描き直す） */
  openViewsChanged(): void;
}

/** アプリケーションが使うポートの組 */
export interface Ports {
  readonly document: DocumentPort;
  readonly clipboard: ClipboardPort;
  readonly notifier: NotifierPort;
  readonly diagnostics: DiagnosticsPort;
  readonly view: ViewPort;
}
