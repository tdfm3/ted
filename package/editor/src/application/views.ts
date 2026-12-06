import type { EditSession, Origin, TableIssue } from '@ted/core';
import type { DocumentRef, ViewId } from './ports';

/**
 * 開いているビュー 1 つの状態（docs/glossary.md の「ビュー」）。
 * 画面の部品（パネル）は持たず、ビューの鍵でアダプタに頼む。
 */
export interface View {
  /** ビューの鍵。新しい表を書き戻すと付け替わる（Views.rekey） */
  id: ViewId;
  readonly document: DocumentRef;
  origin: Origin;
  /** 表の番号（題名に使う。新しい表は 0） */
  tableNumber: number;
  session: EditSession;
  /** 書き戻しを試みたあとだけセルへ色を付ける（格子ビューの状態。EditSession は持たない） */
  highlight: boolean;
  /** 文書の側の変更が表に重なった（書き戻すときに再照合する） */
  conflict: boolean;
  /** 自分の置き換えの途中（文書の変更への追随を無視する） */
  applying: boolean;
  /** セルの編集中（パレットからの構造操作を止める） */
  editing: boolean;
  issues: readonly TableIssue[];
  /** 書き戻して閉じる途中（閉じるときの確認を出さない） */
  closing: boolean;
  disposed: boolean;
}

/** 既存の表のビューの鍵（文書と開始行） */
function existingViewId(document: DocumentRef, startLine: number): ViewId {
  return `${document}#${startLine}` as ViewId;
}

/** 既存の表は「文書と開始行」、新しい表は「文書と挿入する行」から鍵を作る */
export function viewIdOf(document: DocumentRef, origin: Origin): ViewId {
  return origin.kind === 'new'
    ? (`${document}#new@${origin.line}` as ViewId)
    : existingViewId(document, origin.startLine);
}

/** 開いているビューの一覧（同じ表を二重に開かないための鍵で引く） */
export class Views {
  private readonly byId = new Map<ViewId, View>();

  get(id: ViewId): View | undefined {
    return this.byId.get(id);
  }

  add(view: View): void {
    this.byId.set(view.id, view);
  }

  remove(id: ViewId): void {
    this.byId.delete(id);
  }

  /** 鍵を付け替える。閉じたビューは一覧に戻さない */
  rekey(view: View, to: ViewId): void {
    this.byId.delete(view.id);
    view.id = to;
    if (!view.disposed) this.byId.set(to, view);
  }

  /** その行から始まる既存の表のビューが開いているか */
  isOpen(document: DocumentRef, startLine: number): boolean {
    return this.byId.has(existingViewId(document, startLine));
  }

  values(): IterableIterator<View> {
    return this.byId.values();
  }
}
