import type { LineChange } from '@ted/core';
import * as vscode from 'vscode';
import type { ActiveCursor, DocumentPort, DocumentRef, DocumentSnapshot } from '../application/ports';

/** 文書の参照（URI の文字列）にする */
export function documentRefOf(uri: vscode.Uri): DocumentRef {
  return uri.toString() as DocumentRef;
}

/** 文書の変更の知らせから、変更前の座標の行の範囲と増えた行数の並びを作る */
export function lineChangesOf(event: vscode.TextDocumentChangeEvent): LineChange[] {
  return event.contentChanges.map((change) => ({
    startLine: change.range.start.line,
    endLine: change.range.end.line,
    addedLines: change.text.split('\n').length - 1 - (change.range.end.line - change.range.start.line),
  }));
}

/** 文書のポートを、VS Code の TextDocument と WorkspaceEdit で実装する */
export class VscodeDocumentAdapter implements DocumentPort {
  activeCursor(): ActiveCursor | undefined {
    const editor = vscode.window.activeTextEditor;
    if (editor === undefined) return undefined;
    return {
      document: documentRefOf(editor.document.uri),
      line: editor.selection.active.line,
      isMarkdown: editor.document.languageId === 'markdown',
    };
  }

  peek(document: DocumentRef): string | undefined {
    return this.find(document)?.getText();
  }

  async read(document: DocumentRef): Promise<DocumentSnapshot | undefined> {
    let doc: vscode.TextDocument;
    try {
      doc = await vscode.workspace.openTextDocument(vscode.Uri.parse(document));
    } catch {
      return undefined;
    }
    return {
      text: doc.getText(),
      eol: doc.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n',
      isClean: !doc.isDirty && !doc.isUntitled,
    };
  }

  async replace(document: DocumentRef, start: number, end: number, text: string): Promise<boolean> {
    const doc = this.find(document);
    if (doc === undefined) return false;
    const edit = new vscode.WorkspaceEdit();
    edit.replace(doc.uri, new vscode.Range(doc.positionAt(start), doc.positionAt(end)), text);
    return vscode.workspace.applyEdit(edit);
  }

  async save(document: DocumentRef): Promise<void> {
    await this.find(document)?.save();
  }

  /** 開いている文書を引く（read で開いたあとは、ここに入っている） */
  private find(document: DocumentRef): vscode.TextDocument | undefined {
    return vscode.workspace.textDocuments.find((d) => d.uri.toString() === document);
  }
}
