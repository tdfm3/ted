import { locateTables } from '@ted/core';
import * as vscode from 'vscode';
import type { TableEditingService } from '../application/tableEditingService';
import { CODE_LENS_TOOLTIP, codeLensTitle } from '../presentation/host/messages';
import { documentRefOf } from './vscodeDocumentAdapter';

/** Markdown の各表の 1 行目に「Edit Table」を出す */
export class TableCodeLensProvider implements vscode.CodeLensProvider {
  constructor(
    private readonly service: TableEditingService,
    readonly onDidChangeCodeLenses: vscode.Event<void>
  ) {}

  provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
    if (document.languageId !== 'markdown') return [];
    const out: vscode.CodeLens[] = [];
    for (const table of locateTables(document.getText())) {
      const open = this.service.isOpen(documentRefOf(document.uri), table.startLine);
      out.push(
        new vscode.CodeLens(new vscode.Range(table.startLine, 0, table.startLine, 0), {
          title: codeLensTitle(open),
          tooltip: CODE_LENS_TOOLTIP,
          command: 'ted.editTable',
          arguments: [document.uri.toString(), table.startLine],
        })
      );
    }
    return out;
  }
}
