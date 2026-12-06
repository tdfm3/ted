import * as vscode from 'vscode';
import type { Message } from '../application/notification';
import type { NotifierPort, UnsavedChoice, ViewId } from '../application/ports';
import { messageText, UNSAVED_CHOICE_LABEL } from '../presentation/host/messages';

/** ビューの中へトーストを送る口（パネルのアダプタが持つ）。ビューが無ければ false */
export type PostToast = (view: ViewId, text: string) => boolean;

/**
 * 通知のポートを、VS Code の状態バー・警告のメッセージ・ビューの中のトーストで実装する。
 * 文は文言の対応表（messageText）で作り、拡張の名前の接頭辞（ted: ）は、状態バー・警告・確認にだけ付ける
 */
export class VscodeNotifierAdapter implements NotifierPort {
  constructor(private readonly postToast: PostToast) {}

  status(message: Message): void {
    vscode.window.setStatusBarMessage(`ted: ${messageText(message)}`, 3000);
  }

  toast(view: ViewId, message: Message): void {
    const text = messageText(message);
    if (!this.postToast(view, text)) void vscode.window.showWarningMessage(`ted: ${text}`);
  }

  async confirmUnsaved(): Promise<UnsavedChoice> {
    const pick = await vscode.window.showWarningMessage(
      `ted: ${messageText({ id: 'unsavedChanges' })}`,
      { modal: true },
      UNSAVED_CHOICE_LABEL.writeBack,
      UNSAVED_CHOICE_LABEL.discard,
      UNSAVED_CHOICE_LABEL.return
    );
    if (pick === UNSAVED_CHOICE_LABEL.writeBack) return 'writeBack';
    if (pick === UNSAVED_CHOICE_LABEL.discard) return 'discard';
    return 'return';
  }
}
