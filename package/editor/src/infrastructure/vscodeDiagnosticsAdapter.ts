import * as vscode from 'vscode';
import type { DiagnosticsPort, DocumentRef, LocatedIssue, ViewId } from '../application/ports';
import { issueText } from '../presentation/host/messages';

/**
 * 問題パネルのポートを、VS Code の DiagnosticCollection で実装する。
 * 文書ごと・ビューごとの指摘を、1 つの collection にまとめる（同じ文書の複数のビューの指摘を並べて出す）
 */
export class VscodeDiagnosticsAdapter implements DiagnosticsPort, vscode.Disposable {
  private readonly collection = vscode.languages.createDiagnosticCollection('ted');
  private readonly published = new Map<DocumentRef, Map<ViewId, vscode.Diagnostic[]>>();

  publish(document: DocumentRef, view: ViewId, issues: readonly LocatedIssue[]): void {
    const perView = this.published.get(document) ?? new Map<ViewId, vscode.Diagnostic[]>();
    const list = issues.map((located) => {
      const d = new vscode.Diagnostic(
        new vscode.Range(located.line, located.startColumn, located.line, located.endColumn),
        issueText(located.issue),
        located.issue.severity === 'error' ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning
      );
      d.source = 'ted';
      d.code = located.issue.rule;
      return d;
    });
    if (list.length === 0) perView.delete(view);
    else perView.set(view, list);
    this.store(document, perView);
  }

  clear(document: DocumentRef, view: ViewId): void {
    const perView = this.published.get(document);
    if (perView === undefined) return;
    perView.delete(view);
    this.store(document, perView);
  }

  dispose(): void {
    this.collection.dispose();
  }

  private store(document: DocumentRef, perView: Map<ViewId, vscode.Diagnostic[]>): void {
    const uri = vscode.Uri.parse(document);
    if (perView.size === 0) {
      this.published.delete(document);
      this.collection.delete(uri);
      return;
    }
    this.published.set(document, perView);
    this.collection.set(uri, [...perView.values()].flat());
  }
}
