import type { Context } from './dom';
import { pasteMessage } from './outgoing';

/**
 * クリップボード（Ctrl+C / Ctrl+V）の受け口。keydown ではなく copy / paste イベントで受ける。
 * keydown で preventDefault すると paste イベント自体が発火してクリップボードの中身を取れないため（AGENTS.md 規約 13）。
 * VS Code desktop は Webview 内の Ctrl+C / V を一度奪って workbench 経由で copy / paste を戻すが、戻された操作も
 * DOM イベントとしてここへ届く。編集中は何もしない（入力欄の既定＝セル内の文字のコピー / 貼り付け）。
 * 選択中は既定を止めて host へ回す（止めないと隠した入力欄へ文字列が入り、次の編集で混ざる）。
 */
export function installClipboard(ctx: Context): void {
  document.addEventListener(
    'copy',
    (e) => {
      if (ctx.state.editing) return;
      e.preventDefault();
      ctx.post({ type: 'copy' });
    },
    { capture: true }
  );

  document.addEventListener(
    'paste',
    (e) => {
      if (ctx.state.editing) return;
      e.preventDefault();
      const data = (e as ClipboardEvent).clipboardData;
      const text = data?.getData('text/plain') ?? '';
      // HTML 形式（Word / Excel の <table>）は host が先に試す。無ければ載せない（TSV のみの貼り付け元）
      const html = data?.getData('text/html') ?? '';
      ctx.post(pasteMessage(ctx.state.cursor, text, html));
    },
    { capture: true }
  );
}
