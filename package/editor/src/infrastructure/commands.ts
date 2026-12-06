import * as vscode from 'vscode';
import type { TableEditingService } from '../application/tableEditingService';
import { toTableCommand, type TableOpName } from '../presentation/host/protocol';
import { documentRefOf } from './vscodeDocumentAdapter';
import type { VscodeViewAdapter } from './vscodeViewAdapter';

/**
 * コマンドを登録する（コマンドの ID は変えない。利用者のキーの割り当てと設定が外れるため）。
 * 行と列の操作・配置・列の範囲・拡大と縮小・列の幅は、打鍵を Webview の keydown が受ける。
 * ここはパレットと利用者のキーバインド用（キーが届かない環境の逃げ道。AGENTS.md の規約 13）
 */
export function registerCommands(service: TableEditingService, view: VscodeViewAdapter): vscode.Disposable[] {
  const cmd = (id: string, fn: (...args: unknown[]) => unknown): vscode.Disposable =>
    vscode.commands.registerCommand(id, fn);

  /** アクティブなビューへ、パレットから操作を適用する */
  const op = (name: TableOpName): void => {
    const id = view.activeView();
    if (id !== undefined) service.applyCommandFromPalette(id, toTableCommand(name));
  };

  return [
    // CodeLens からは文書と行が届く。引数が無ければ、アクティブなエディタのカーソルの行で開く
    cmd('ted.editTable', (uri, line) => {
      if (typeof uri === 'string' && typeof line === 'number') {
        service.openTable(documentRefOf(vscode.Uri.parse(uri)), line);
      } else {
        service.openTableAtCursor();
      }
    }),
    cmd('ted.insertCol', () => op('insertCol')),
    cmd('ted.insertColLeft', () => op('insertColLeft')),
    cmd('ted.copyCol', () => op('copyCol')),
    cmd('ted.pasteCol', () => op('pasteCol')),
    cmd('ted.deleteCol', () => op('deleteCol')),
    cmd('ted.insertRowAbove', () => op('insertRowAbove')),
    cmd('ted.insertRowBelow', () => op('insertRowBelow')),
    cmd('ted.deleteRow', () => op('deleteRow')),
    // Ctrl+M の列の範囲は Webview が起点を持つので、Webview へ頼む
    cmd('ted.toggleColumnRange', () => view.exec('toggleRange')),
    cmd('ted.alignLeft', () => op('alignLeft')),
    cmd('ted.alignCenter', () => op('alignCenter')),
    cmd('ted.alignRight', () => op('alignRight')),
    cmd('ted.selectAll', () => view.exec('selectAll')),
    cmd('ted.clearCols', () => op('clearCols')),
    cmd('ted.copyClipboard', () => {
      const id = view.activeView();
      if (id !== undefined) service.copyFromPalette(id);
    }),
    cmd('ted.pasteClipboard', () => {
      const id = view.activeView();
      if (id !== undefined) void service.pasteFromPalette(id);
    }),
    // 拡大・縮小と列の幅は、Webview だけが持つ見た目の状態（AGENTS.md の規約 21）
    cmd('ted.zoomIn', () => view.exec('zoomIn')),
    cmd('ted.zoomOut', () => view.exec('zoomOut')),
    cmd('ted.zoomReset', () => view.exec('zoomReset')),
    cmd('ted.fitColumn', () => view.exec('fitColumn')),
    cmd('ted.resetColumnWidths', () => view.exec('resetColumnWidths')),
    // 取り消し・やり直し・書き戻しは Webview へ回す（セルの編集中は入力欄の中の取り消し、確定してから書き戻す）
    cmd('ted.undo', () => view.exec('undo')),
    cmd('ted.redo', () => view.exec('redo')),
    cmd('ted.apply', () => view.exec('apply')),
    cmd('ted.saveClose', () => view.exec('applyClose')),
    cmd('ted.showProblems', () => vscode.commands.executeCommand('workbench.actions.view.problems')),
  ];
}
