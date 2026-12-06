import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as nodePath from 'node:path';
import type { CellPosition, Table, TableIssue } from '@ted/core';
import * as vscode from 'vscode';
import type { DocumentRef, ViewId, ViewPort } from '../application/ports';
import type { TableEditingService } from '../application/tableEditingService';
import {
  parseWebviewMessage,
  toTableCommand,
  type ExecMessage,
  type HostToWebview,
} from '../presentation/host/protocol';
import { clampFontSize, sanitizeFontFamily } from '../presentation/host/settings';
import { buildGridHtml, buildShellHtml, viewTitle } from '../presentation/host/view';

const VIEW_TYPE = 'ted.tableView';

/** パレットから Webview へ頼むこと（Webview だけが持つ状態と、セルの編集中の取り消し・確定） */
export type ExecAction = Exclude<ExecMessage['action'], 'endEdit'>;

/** 開いているパネル。鍵は書き戻しで付け替わるので、イベントの配線は this を通して今の鍵を読む */
interface PanelEntry {
  id: ViewId;
  readonly panel: vscode.WebviewPanel;
}

/** 設定 ted.fontFamily / ted.fontSize（settings.ts で検査済みの値） */
function readFontSettings(): { fontFamily: string; fontSize: number } {
  const cfg = vscode.workspace.getConfiguration('ted');
  return {
    fontFamily: sanitizeFontFamily(cfg.get<unknown>('fontFamily')),
    fontSize: clampFontSize(cfg.get<unknown>('fontSize')),
  };
}

/**
 * ビューのポートを、VS Code の WebviewPanel で実装する。
 * Webview からのメッセージは parseWebviewMessage で検証してから、表の編集のユースケースへ振り分ける（不正なものは無視する）。
 * パレットの拡大・縮小・列の幅・列の範囲・取り消し・書き戻しは、アクティブなビューの Webview へ exec で頼む（AGENTS.md の規約 13・21）
 */
export class VscodeViewAdapter implements ViewPort {
  private readonly entries = new Map<ViewId, PanelEntry>();
  private readonly webviewScript: string;
  /** 拡張の版（Webview の起動ログに出す。実機で動いている版の確認用） */
  private readonly version: string;
  private readonly openViewsEmitter = new vscode.EventEmitter<void>();
  /** 開いているビューの一覧が変わった（CodeLens の描き直し） */
  readonly onDidChangeOpenViews = this.openViewsEmitter.event;
  private service: TableEditingService | undefined = undefined;

  constructor(context: vscode.ExtensionContext) {
    let script = '';
    try {
      script = readFileSync(nodePath.join(context.extensionPath, 'dist', 'webview.js'), 'utf8');
    } catch {
      // バンドル欠落時は表示のみ（クリック・編集操作が効かない）で継続する
    }
    this.webviewScript = script;
    const pkg = context.extension.packageJSON as { version?: unknown };
    this.version = typeof pkg.version === 'string' ? pkg.version : '';
    context.subscriptions.push(this.openViewsEmitter);
  }

  /** ユースケースをつなぐ（組み立てのとき、パネルを作る前に 1 回だけ） */
  attach(service: TableEditingService): void {
    this.service = service;
  }

  // --- ViewPort ---

  open(view: ViewId, document: DocumentRef, tableNumber: number, table: Table): void {
    const title = viewTitle(nodePath.basename(vscode.Uri.parse(document).fsPath), tableNumber);
    const panel = vscode.window.createWebviewPanel(VIEW_TYPE, title, vscode.ViewColumn.Beside, {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [],
    });
    const entry: PanelEntry = { id: view, panel };
    this.entries.set(view, entry);
    this.wire(entry, table);
  }

  reveal(view: ViewId): void {
    this.entries.get(view)?.panel.reveal(vscode.ViewColumn.Beside);
  }

  render(view: ViewId, table: Table, issues: readonly TableIssue[], highlight: boolean, cursor: CellPosition): void {
    this.post(view, { type: 'update', bodyHtml: buildGridHtml(table, issues, highlight), cursor });
  }

  endEdit(view: ViewId): void {
    this.post(view, { type: 'exec', action: 'endEdit' });
  }

  close(view: ViewId): void {
    this.entries.get(view)?.panel.dispose();
  }

  rekey(from: ViewId, to: ViewId): void {
    const entry = this.entries.get(from);
    if (entry === undefined) return;
    this.entries.delete(from);
    entry.id = to;
    this.entries.set(to, entry);
  }

  setEditing(active: boolean): void {
    void vscode.commands.executeCommand('setContext', 'ted.editing', active);
  }

  openViewsChanged(): void {
    this.openViewsEmitter.fire();
  }

  // --- 通知とパレットのための口 ---

  /** ビューの中へトーストを送る。ビューが無ければ false（通知のアダプタが警告のメッセージにする） */
  postToast(view: ViewId, text: string): boolean {
    return this.post(view, { type: 'toast', text });
  }

  /** アクティブなビューの鍵 */
  activeView(): ViewId | undefined {
    for (const entry of this.entries.values()) {
      if (entry.panel.active) return entry.id;
    }
    return undefined;
  }

  /** アクティブなビューの Webview へ頼む */
  exec(action: ExecAction): void {
    const view = this.activeView();
    if (view !== undefined) this.post(view, { type: 'exec', action });
  }

  /** 設定の変更を開いている全ビューへ配る（外殻は作り直さない＝カーソル・範囲・編集中を失わない） */
  onConfigurationChanged(e: vscode.ConfigurationChangeEvent): void {
    if (!e.affectsConfiguration('ted')) return;
    const font = readFontSettings();
    for (const entry of this.entries.values()) {
      this.post(entry.id, { type: 'style', fontFamily: font.fontFamily, fontSize: font.fontSize });
    }
  }

  // --- パネルの配線 ---

  /** 外殻の設定とイベントの配線（作り直しでも使う） */
  private wire(entry: PanelEntry, table: Table): void {
    const { panel } = entry;
    const nonce = randomBytes(16).toString('base64');
    const font = readFontSettings();
    panel.webview.options = { enableScripts: true, localResourceRoots: [] };
    panel.webview.html = buildShellHtml({
      title: panel.title,
      bodyHtml: buildGridHtml(table),
      nonce,
      script: this.webviewScript,
      version: this.version,
      fontFamily: font.fontFamily,
      fontSize: font.fontSize,
    });
    panel.webview.onDidReceiveMessage((raw) => this.onMessage(entry, raw));
    panel.onDidChangeViewState(() => {
      if (!panel.active) this.service?.deactivated(entry.id);
    });
    panel.onDidDispose(() => {
      if (this.entries.get(entry.id) === entry) this.entries.delete(entry.id);
      void this.service?.closed(entry.id);
    });
  }

  /** Webview からのメッセージを検証し、ユースケースへ振り分ける（不正なものは無視する） */
  private onMessage(entry: PanelEntry, raw: unknown): void {
    const service = this.service;
    const msg = parseWebviewMessage(raw);
    if (service === undefined || msg === null) return;
    const id = entry.id;
    switch (msg.type) {
      case 'ready':
        service.render(id);
        break;
      case 'op':
        service.applyCommand(id, toTableCommand(msg.name));
        break;
      case 'cursor':
        // カーソルは表の中に収め、列の範囲は表の中の列だけを採る（Webview と host の列数が一時的に食い違っても壊れない）
        service.moveCursor(id, { row: msg.row, column: msg.column }, msg.selection ?? null);
        break;
      case 'setCell':
        service.setCell(id, { row: msg.row, column: msg.column }, msg.value);
        break;
      case 'copy':
        service.copy(id);
        break;
      case 'paste':
        service.paste(id, { row: msg.row, column: msg.column }, msg.text, msg.html);
        break;
      case 'editing':
        service.setEditing(id, msg.active);
        break;
      case 'undo':
        service.undo(id);
        break;
      case 'redo':
        service.redo(id);
        break;
      case 'save':
        void service.save(id, msg.close);
        break;
    }
  }

  /** パネルが開いていれば送る。開いていなければ false */
  private post(view: ViewId, msg: HostToWebview): boolean {
    const entry = this.entries.get(view);
    if (entry === undefined) return false;
    void entry.panel.webview.postMessage(msg);
    return true;
  }
}
