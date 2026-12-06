import * as vscode from 'vscode';
import { TableEditingService } from './application/tableEditingService';
import { registerCommands } from './infrastructure/commands';
import { TableCodeLensProvider } from './infrastructure/tableCodeLensProvider';
import { VscodeClipboardAdapter } from './infrastructure/vscodeClipboardAdapter';
import { VscodeDiagnosticsAdapter } from './infrastructure/vscodeDiagnosticsAdapter';
import { documentRefOf, lineChangesOf, VscodeDocumentAdapter } from './infrastructure/vscodeDocumentAdapter';
import { VscodeNotifierAdapter } from './infrastructure/vscodeNotifierAdapter';
import { VscodeViewAdapter } from './infrastructure/vscodeViewAdapter';

/**
 * ted（Markdown 表エディター）の起動の入口（全体の組み立てだけ。composition root）。
 * - 表の編集のユースケース（application/tableEditingService.ts）に、VS Code の API を使うアダプタ（infrastructure/）をつなぐ
 * - Markdown の各表の 1 行目に CodeLens「Edit Table」を出し、押すと格子の Webview を横に開く
 * - 開いている間の正は拡張ホストの表。Markdown は書き戻し（Ctrl+S・保存して閉じる）まで変えない
 */
export function activate(context: vscode.ExtensionContext): void {
  const view = new VscodeViewAdapter(context);
  const diagnostics = new VscodeDiagnosticsAdapter();
  const service = new TableEditingService({
    document: new VscodeDocumentAdapter(),
    clipboard: new VscodeClipboardAdapter(),
    notifier: new VscodeNotifierAdapter((id, text) => view.postToast(id, text)),
    diagnostics,
    view,
  });
  view.attach(service);

  context.subscriptions.push(
    diagnostics,
    vscode.languages.registerCodeLensProvider(
      [
        { language: 'markdown', scheme: 'file' },
        { language: 'markdown', scheme: 'untitled' },
      ],
      new TableCodeLensProvider(service, view.onDidChangeOpenViews)
    ),
    vscode.workspace.onDidChangeTextDocument((e) =>
      service.documentChanged(documentRefOf(e.document.uri), () => e.document.getText(), lineChangesOf(e))
    ),
    vscode.workspace.onDidChangeConfiguration((e) => view.onConfigurationChanged(e)),
    ...registerCommands(service, view)
  );
}

export function deactivate(): void {}
