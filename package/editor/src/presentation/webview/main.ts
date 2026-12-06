import type { WebviewToHost } from '../host/protocol';
import { installCellEditor } from './cellEditor';
import { installClipboard } from './clipboard';
import { installColumnResize } from './columnResize';
import type { Context } from './dom';
import { installHostMessages } from './hostMessages';
import { focusInput } from './inputBox';
import { installKeyboard } from './keyboard';
import { installPointer } from './pointer';
import { createState } from './state';
import { installZoom } from './zoomControl';

/**
 * Webview クライアントの入口。状態を作り、各受け口を登録し、ready を送る。
 *
 * 受け持ちの分け方（presentation/webview/）:
 * - DOM を使わない状態と判定（テストあり）: state.ts（状態のまとまりと変化）、keyboard.ts と pointer.ts の判定の関数、
 *   outgoing.ts（host へ送るメッセージ）、keymap.ts・columnSelection.ts・colwidth.ts・zoom.ts
 * - DOM の部品: dom.ts（要素・格子の大きさ・トースト・Context）、inputBox.ts（入力欄の位置と高さ）、cursor.ts（カーソルと列の範囲の表示と伝達）、
 *   cellEditor.ts（編集と日本語入力）、columnResize.ts（列の幅）、zoomControl.ts（拡大率と設定の反映）
 * - 受け口: keyboard.ts・pointer.ts の install…、clipboard.ts、hostMessages.ts
 *
 * 動きの要点:
 * - カーソルと列の範囲は client が持ち、変わるたび host へミラーする（コマンドは host 側の写しを使う）
 * - 取り消し / 書き戻し / 問題パネル（Ctrl+Z / Y / S / Shift+M）は contributes.keybindings（host）の領分。
 *   行 / 列の構造操作と列範囲（Ctrl+L / U / D / BackSpace / Delete / Shift+L / Shift+C / Shift+V / M / A）と
 *   配置（修飾なしの F2 / F3 / F4）は keyboard.ts の keydown（capture 段階）が受ける（keymap.ts・AGENTS.md 規約 13）
 * - クリップボード（Ctrl+C / Ctrl+V）は keydown ではなく copy / paste イベントで受ける（clipboard.ts）
 * - セルの入力は #ted-input（textarea 1 個）を現在セルに重ねて行う。選択中も不可視のまま
 *   フォーカスを持たせるので、打ち始め・日本語入力の変換が同じ要素で途切れず続く
 * - 見た目だけの状態（列幅と拡大率・AGENTS.md 規約 21）は client だけが持ち、host へ送らない
 * - protocol からは type-only import（zod を webview バンドルへ含めない）
 */

declare function acquireVsCodeApi(): { postMessage(msg: unknown): void };

const vscodeApi = acquireVsCodeApi();

const ctx: Context = {
  state: createState(),
  post: (message: WebviewToHost) => vscodeApi.postMessage(message),
};

// 登録の順は、作業前の 1 ファイルのときと同じ（同じ要素・同じ種類・同じ段階のイベントで、効く順を変えないため）
installColumnResize(ctx);
installZoom(ctx);
installPointer(ctx);
installKeyboard(ctx);
installClipboard(ctx);
installCellEditor(ctx);

/** ビューへ戻ったときに入力欄へフォーカスを戻す（選択中のキー操作をすぐ受けられるようにする） */
window.addEventListener('focus', () => {
  if (!ctx.state.editing) focusInput();
});

installHostMessages(ctx);

ctx.post({ type: 'ready' });
