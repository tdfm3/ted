import * as vscode from 'vscode';
import type { ClipboardPort } from '../application/ports';

/** クリップボードのポートを、VS Code のクリップボード（テキストだけ）で実装する */
export class VscodeClipboardAdapter implements ClipboardPort {
  async writeText(text: string): Promise<void> {
    await vscode.env.clipboard.writeText(text);
  }

  async readText(): Promise<string> {
    return vscode.env.clipboard.readText();
  }
}
