import type { CellPosition, Table, TableIssue } from '@ted/core';
import type { Message } from '../../src/application/notification';
import type {
  ActiveCursor,
  ClipboardPort,
  DiagnosticsPort,
  DocumentPort,
  DocumentRef,
  DocumentSnapshot,
  LocatedIssue,
  NotifierPort,
  Ports,
  UnsavedChoice,
  ViewId,
  ViewPort,
} from '../../src/application/ports';
import { messageText } from '../../src/presentation/host/messages';

/**
 * ポートのメモリの上の偽物（偽物にするのはポートだけ。core は本物を使う）。
 * 通知は、文言の対応表で文にして貯める（期待を文のまま書くため）。
 */

export class FakeDocumentPort implements DocumentPort {
  readonly texts = new Map<DocumentRef, string>();
  active: ActiveCursor | undefined = undefined;
  eol = '\n';
  isClean = true;
  readFails = false;
  replaceFails = false;
  saves = 0;
  readonly replaced: { start: number; end: number; text: string }[] = [];
  /** 置き換えのあと（VS Code が文書の変更を伝える場面を模す） */
  onReplace: ((document: DocumentRef, text: string) => void) | undefined = undefined;

  activeCursor(): ActiveCursor | undefined {
    return this.active;
  }

  peek(document: DocumentRef): string | undefined {
    return this.texts.get(document);
  }

  async read(document: DocumentRef): Promise<DocumentSnapshot | undefined> {
    const text = this.texts.get(document);
    if (this.readFails || text === undefined) return undefined;
    return { text, eol: this.eol, isClean: this.isClean };
  }

  async replace(document: DocumentRef, start: number, end: number, text: string): Promise<boolean> {
    const old = this.texts.get(document);
    if (this.replaceFails || old === undefined) return false;
    const next = old.slice(0, start) + text + old.slice(end);
    this.texts.set(document, next);
    this.replaced.push({ start, end, text });
    this.onReplace?.(document, next);
    return true;
  }

  async save(): Promise<void> {
    this.saves++;
  }
}

export class FakeClipboardPort implements ClipboardPort {
  text = '';

  async writeText(text: string): Promise<void> {
    this.text = text;
  }

  async readText(): Promise<string> {
    return this.text;
  }
}

export class FakeNotifierPort implements NotifierPort {
  readonly statuses: string[] = [];
  readonly toasts: { view: ViewId; text: string }[] = [];
  answer: UnsavedChoice = 'return';
  confirms = 0;

  status(message: Message): void {
    this.statuses.push(messageText(message));
  }

  toast(view: ViewId, message: Message): void {
    this.toasts.push({ view, text: messageText(message) });
  }

  async confirmUnsaved(): Promise<UnsavedChoice> {
    this.confirms++;
    return this.answer;
  }
}

export class FakeDiagnosticsPort implements DiagnosticsPort {
  /** 文書とビューごとの、いま出ている指摘 */
  readonly published = new Map<string, readonly LocatedIssue[]>();

  publish(document: DocumentRef, view: ViewId, issues: readonly LocatedIssue[]): void {
    this.published.set(`${document}|${view}`, issues);
  }

  clear(document: DocumentRef, view: ViewId): void {
    this.published.delete(`${document}|${view}`);
  }
}

export interface Rendered {
  readonly view: ViewId;
  readonly table: Table;
  readonly issues: readonly TableIssue[];
  readonly highlight: boolean;
  readonly cursor: CellPosition;
}

export class FakeViewPort implements ViewPort {
  readonly opened: { view: ViewId; document: DocumentRef; tableNumber: number; table: Table }[] = [];
  readonly revealed: ViewId[] = [];
  readonly renders: Rendered[] = [];
  readonly endEdits: ViewId[] = [];
  readonly closes: ViewId[] = [];
  readonly rekeys: { from: ViewId; to: ViewId }[] = [];
  readonly editing: boolean[] = [];
  viewsChanged = 0;

  open(view: ViewId, document: DocumentRef, tableNumber: number, table: Table): void {
    this.opened.push({ view, document, tableNumber, table });
  }

  reveal(view: ViewId): void {
    this.revealed.push(view);
  }

  render(view: ViewId, table: Table, issues: readonly TableIssue[], highlight: boolean, cursor: CellPosition): void {
    this.renders.push({ view, table, issues, highlight, cursor });
  }

  endEdit(view: ViewId): void {
    this.endEdits.push(view);
  }

  close(view: ViewId): void {
    this.closes.push(view);
  }

  rekey(from: ViewId, to: ViewId): void {
    this.rekeys.push({ from, to });
  }

  setEditing(active: boolean): void {
    this.editing.push(active);
  }

  openViewsChanged(): void {
    this.viewsChanged++;
  }
}

export interface Fakes {
  readonly document: FakeDocumentPort;
  readonly clipboard: FakeClipboardPort;
  readonly notifier: FakeNotifierPort;
  readonly diagnostics: FakeDiagnosticsPort;
  readonly view: FakeViewPort;
  readonly ports: Ports;
}

export function fakes(): Fakes {
  const document = new FakeDocumentPort();
  const clipboard = new FakeClipboardPort();
  const notifier = new FakeNotifierPort();
  const diagnostics = new FakeDiagnosticsPort();
  const view = new FakeViewPort();
  return { document, clipboard, notifier, diagnostics, view, ports: { document, clipboard, notifier, diagnostics, view } };
}
