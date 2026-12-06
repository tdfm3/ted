import { z } from 'zod';
import type { CellPosition, TableCommand } from '@ted/core';

/**
 * Webview と host の postMessage プロトコル。
 * webview → host は必ず parseWebviewMessage で検証する（不正・未知は null＝無視）。
 * host → webview は host 発のため実行時検証を持たない（型共有のみ）。
 * webview クライアントからは type-only import すること（zod を webview バンドルへ含めない）。
 */

/** セルの位置と列番号（0 始まりの整数）。セルの位置は core の CellPosition と同じ形（row / column）で運ぶ */
const row = z.number().int().min(0);
const column = z.number().int().min(0);

/**
 * 行 / 列の構造操作。Webview の keydown が発火元（contributes.keybindings ではない）。
 * 隠した入力欄にフォーカスを置いている間、Ctrl+BackSpace / Ctrl+Delete は
 * 編集キーとして Webview 内で消費され VS Code のキーバインドまで届かないため
 * （実機で確認済み）、発火元を Webview に一本化している。
 * 列の左追加（Ctrl+Shift+L）/ コピー（Ctrl+Shift+C）/ 貼り付け（Ctrl+Shift+V）を追加。
 * deleteCol は切り取り（バッファ格納 + 削除）で、Ctrl+M の範囲があれば範囲全体に効く。
 * 配置（alignLeft / alignCenter / alignRight＝F2 / F3 / F4）と列のクリア（clearCols＝範囲つきの Delete / BackSpace）を追加。
 * 対象はいずれも Ctrl+M / Ctrl+A の範囲があれば範囲全体、無ければ現在列。selectAll（Ctrl+A）は Webview 内で完結するので op ではない。
 */
export const TableOpName = z.enum([
  'insertCol',
  'insertColLeft',
  'deleteCol',
  'copyCol',
  'pasteCol',
  'insertRowAbove',
  'insertRowBelow',
  'deleteRow',
  'alignLeft',
  'alignCenter',
  'alignRight',
  'clearCols',
]);
export type TableOpName = z.infer<typeof TableOpName>;

/**
 * メッセージとパレットの操作の名前（コマンドの ID と同じ。利用者のキーの割り当てを外さないため変えない）を、
 * core の操作の名前にする（docs/functional-design.md の「操作の名前とコマンドの ID」）
 */
const TABLE_COMMAND_OF: Readonly<Record<TableOpName, TableCommand>> = {
  insertCol: 'insertColumnRight',
  insertColLeft: 'insertColumnLeft',
  deleteCol: 'cutColumns',
  copyCol: 'copyColumns',
  pasteCol: 'pasteColumns',
  insertRowAbove: 'insertRowAbove',
  insertRowBelow: 'insertRowBelow',
  deleteRow: 'deleteRow',
  alignLeft: 'alignLeft',
  alignCenter: 'alignCenter',
  alignRight: 'alignRight',
  clearCols: 'clearColumns',
};

/** 操作の名前を、core の操作の名前にする */
export function toTableCommand(name: TableOpName): TableCommand {
  return TABLE_COMMAND_OF[name];
}

export const WebviewToHost = z.discriminatedUnion('type', [
  /** 外殻の読み込み完了。host が最初の update を返す */
  z.strictObject({ type: z.literal('ready') }),
  /** 行 / 列の構造操作（Webview の keydown が判定して送る） */
  z.strictObject({ type: z.literal('op'), name: TableOpName }),
  /** カーソル移動のミラー（コマンドは host 側の写しを使う）。selection は Ctrl+M / Ctrl+A の列の範囲（指定中のみ・昇順の列番号） */
  z.strictObject({ type: z.literal('cursor'), row, column, selection: z.array(column).optional() }),
  /**
   * セルの確定。Enter / Tab・他のセルのクリック・下部バーのボタン・exec の apply / applyClose / endEdit（ビューを離れたとき）で送る。
   * 範囲の無いときの Delete・BackSpace による空化も、この形で送る。入力欄の blur では確定しない（AGENTS.md 規約 16）
   */
  z.strictObject({ type: z.literal('setCell'), row, column, value: z.string() }),
  /**
   * クリップボードとの往復。Webview の copy / paste イベントが発火元（keydown ではない・AGENTS.md 規約 13）。
   * paste は clipboardData の text/plain をそのまま運び、text/html があれば html にも載せる（空なら省く）。
   * 解釈は host（core の fromHtmlTable を先に試し、null なら fromTsv）。copy は host が書く。
   */
  z.strictObject({ type: z.literal('copy') }),
  z.strictObject({ type: z.literal('paste'), row, column, text: z.string(), html: z.string().optional() }),
  /** セル編集の開始 / 終了。host は context key ted.editing に反映する */
  z.strictObject({ type: z.literal('editing'), active: z.boolean() }),
  /** exec undo / redo の返答（セル編集中でないとき＝表の取り消し） */
  z.strictObject({ type: z.literal('undo') }),
  z.strictObject({ type: z.literal('redo') }),
  /** 書き戻し（close: true は「保存して閉じる」） */
  z.strictObject({ type: z.literal('save'), close: z.boolean() }),
]);
export type WebviewToHost = z.infer<typeof WebviewToHost>;

export interface UpdateMessage {
  type: 'update';
  /** #ted-root の中身（格子 HTML） */
  bodyHtml: string;
  cursor: CellPosition;
}

export interface ExecMessage {
  type: 'exec';
  /**
   * undo / redo: セル編集中なら入力欄内の取り消し、そうでなければ host の編集セッションへ回す。
   * apply / applyClose: 編集中なら確定してから書き戻しを依頼する。
   * endEdit: セル編集中なら確定して選択中へ戻す（ビューが非アクティブになったとき。
   *   ウィンドウが切り替わると入力欄の blur が発火しないことがあり、
   *   編集中のまま取り残されると行 / 列のキーが効かなくなるため）。
   * toggleRange: Ctrl+M の列範囲トグル（パレット / 利用者のキーバインドの ted.toggleColumnRange から。
   *   Ctrl+M の打鍵そのものは Webview の keydown が受けて host を経由しない）。
   * selectAll: Ctrl+A の全列範囲（パレットの ted.selectAll から。打鍵の Ctrl+A は Webview が直接受ける）。
   * zoomIn / zoomOut / zoomReset: 一時的な拡大 / 縮小（パレットから。打鍵の Ctrl+= / - / 0 は Webview が直接受ける）。
   * fitColumn / resetColumnWidths: 現在列の幅を内容に合わせる / すべての列幅を自動へ戻す（パレットから）。
   *   列幅と拡大率は Webview だけが持つ見た目の状態なので、host は exec で頼むだけ（AGENTS.md 規約 21）
   */
  action:
    | 'undo'
    | 'redo'
    | 'apply'
    | 'applyClose'
    | 'endEdit'
    | 'toggleRange'
    | 'selectAll'
    | 'zoomIn'
    | 'zoomOut'
    | 'zoomReset'
    | 'fitColumn'
    | 'resetColumnWidths';
}

/**
 * 設定（ted.fontFamily / ted.fontSize）の反映。外殻を作り直さずに CSS 変数だけ差し替える
 * （カーソル・列範囲・編集中を失わない）。値は host が settings.ts で検査済み。Webview は style.setProperty で適用する
 */
export interface StyleMessage {
  type: 'style';
  fontFamily: string;
  fontSize: number;
}

export interface ToastMessage {
  type: 'toast';
  text: string;
}

export type HostToWebview = UpdateMessage | ExecMessage | ToastMessage | StyleMessage;

/** webview からの受信メッセージを検証する。不正は null（無視） */
export function parseWebviewMessage(raw: unknown): WebviewToHost | null {
  const result = WebviewToHost.safeParse(raw);
  return result.success ? result.data : null;
}
