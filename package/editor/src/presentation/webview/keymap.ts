import type { TableOpName } from '../host/protocol';

/**
 * 行 / 列の構造操作と列範囲のキー判定（純粋関数・vitest 対象）。
 *
 * これらは `contributes.keybindings` ではなく Webview の keydown で受ける（AGENTS.md 規約 13）。
 * 選択中は日本語入力のために隠した入力欄へフォーカスを置いているため、
 * Ctrl+BackSpace / Ctrl+Delete は VS Code のキーバインドまで届かないことがある（実機で確認済み）。
 *
 * 判定は **物理キー `code` を第一** とする。IME が有効なときは `key` が 'Process'（keyCode 229）へ
 * 化けることがあり、`key` だけで見ると取りこぼす（実機で確認済み）。`key` は配列違いの保険。
 *
 * 列操作（Ctrl+Shift+L＝左に追加 / Ctrl+Shift+C＝コピー / Ctrl+Shift+V＝貼り付け）と
 * Ctrl+M（列の範囲指定）もここで受ける。Ctrl+Shift+C / V は VS Code 既定（外部ターミナル / Markdown プレビュー）と
 * 重なるが、Webview の capture 段階で preventDefault + stopPropagation するため、表ビューがアクティブな間は
 * VS Code まで届かない（テキストエディタへ戻れば既定どおり効く）。Ctrl+Shift+M（問題パネル）は keybindings 側。
 *
 * Ctrl+A（全列を範囲に・Webview 内で完結）と、修飾なしの F2 / F3 / F4（配置）もここで受ける。
 * F キーも Ctrl 系と同じ capture 段階のハンドラで受ける（フォーカス位置で効き方が変わらないように）。
 * Ctrl+C / Ctrl+V はキーでは受けず、Webview の copy / paste イベントが入口（keydown で preventDefault すると
 * paste イベント自体が発火せず、クリップボードの中身を取れないため）。
 *
 * 拡大 / 縮小（Ctrl+= / Ctrl+- / Ctrl+0・テンキー・Shift 併用可）もここで受ける（`zoomOpOf`）。
 * Webview 内で完結し（toggleRange / selectAll と同じ）、モデルに触れないので編集中でも効く。
 * capture 段階で preventDefault + stopPropagation するので、表ビューがアクティブな間は VS Code の
 * workbench.action.zoomIn / zoomOut / focusSideBar（Ctrl+0）へ転送されない。Ctrl+Shift+S（書き戻して閉じる）は
 * ここでは拾わず、Ctrl+S と同じ転送経路で contributes.keybindings に届く。
 *
 * 判定関数には KeyboardEvent をそのまま渡すこと。`{ ...e }` のスプレッドで複製すると key / code / 修飾キーは
 * プロトタイプ側のアクセサなので落ち、判定が常に undefined になる。
 */

/**
 * Webview の keydown が判定するキー操作。TableOpName は host へ op として送り、
 * toggleRange（Ctrl+M）と selectAll（Ctrl+A）は Webview 内で完結する（範囲の状態は Webview が持つため）
 */
export type KeyAction = TableOpName | 'toggleRange' | 'selectAll';

/** Ctrl 単独 + 物理キー（`KeyboardEvent.code`）からの対応。IME でも化けない */
export const CTRL_OPS_BY_CODE: Readonly<Record<string, KeyAction>> = {
  KeyL: 'insertCol',
  KeyU: 'insertRowAbove',
  KeyD: 'insertRowBelow',
  KeyM: 'toggleRange',
  KeyA: 'selectAll',
  Backspace: 'deleteCol',
  Delete: 'deleteRow',
};

/** Ctrl 単独 + 文字（`KeyboardEvent.key` の小文字）からの対応。`code` が取れないときの保険 */
export const CTRL_OPS_BY_KEY: Readonly<Record<string, KeyAction>> = {
  l: 'insertCol',
  u: 'insertRowAbove',
  d: 'insertRowBelow',
  m: 'toggleRange',
  a: 'selectAll',
  backspace: 'deleteCol',
  delete: 'deleteRow',
};

/** 配置の操作名（F2 / F3 / F4。host の op） */
export type AlignOpName = 'alignLeft' | 'alignCenter' | 'alignRight';

/** 修飾なし + 物理キーからの対応（配置）。IME でも化けない */
export const PLAIN_OPS_BY_CODE: Readonly<Record<string, AlignOpName>> = {
  F2: 'alignLeft',
  F3: 'alignCenter',
  F4: 'alignRight',
};

/** 修飾なし + `KeyboardEvent.key` の小文字からの対応。`code` が取れないときの保険 */
export const PLAIN_OPS_BY_KEY: Readonly<Record<string, AlignOpName>> = {
  f2: 'alignLeft',
  f3: 'alignCenter',
  f4: 'alignRight',
};

/** Ctrl+Shift + 物理キーからの対応（列の左追加 / コピー / 貼り付け） */
export const CTRL_SHIFT_OPS_BY_CODE: Readonly<Record<string, KeyAction>> = {
  KeyL: 'insertColLeft',
  KeyC: 'copyCol',
  KeyV: 'pasteCol',
};

/** Ctrl+Shift + 文字からの対応（`code` が取れないときの保険） */
export const CTRL_SHIFT_OPS_BY_KEY: Readonly<Record<string, KeyAction>> = {
  l: 'insertColLeft',
  c: 'copyCol',
  v: 'pasteCol',
};

/**
 * 入力欄の編集操作（`InputEvent.inputType`）からの対応。keydown の保険。
 *
 * 日本語入力が有効なとき、隠した入力欄にフォーカスがあると keydown が IME に食われて
 * `key` が化けたり、そもそもハンドラまで届かないことがある（実機で報告あり）。
 * その場合でも Ctrl+BackSpace / Ctrl+Delete は入力欄の編集操作として `beforeinput` を発火するため、
 * そちらでも受けられるようにする。keydown 側で `preventDefault` すると `beforeinput` は発火しないので
 * 二重に実行されることはない（ブラウザの仕様による自然な重複排除）。
 */
export const OPS_BY_INPUT_TYPE: Readonly<Record<string, TableOpName>> = {
  deleteWordBackward: 'deleteCol',
  deleteWordForward: 'deleteRow',
};

/** `beforeinput` の inputType から構造操作を引く。該当しなければ undefined */
export function inputTypeOpOf(inputType: string | undefined): TableOpName | undefined {
  return inputType === undefined ? undefined : OPS_BY_INPUT_TYPE[inputType];
}

/** 判定に使うキーイベントの最小形（KeyboardEvent がそのまま渡せる） */
export interface KeyLike {
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  code?: string;
  key?: string;
}

/**
 * その打鍵が行 / 列の構造操作・列範囲かを返す。該当しなければ undefined。
 * Ctrl 単独と Ctrl+Shift の組み合わせだけを見る（Alt / Meta が混ざれば対象外。Ctrl+Alt+T は表を開く＝別担当）。
 */
export function ctrlOpOf(e: KeyLike): KeyAction | undefined {
  if (!e.ctrlKey || e.altKey || e.metaKey) return undefined;
  const byCode = e.shiftKey ? CTRL_SHIFT_OPS_BY_CODE : CTRL_OPS_BY_CODE;
  const byKey = e.shiftKey ? CTRL_SHIFT_OPS_BY_KEY : CTRL_OPS_BY_KEY;
  const fromCode = e.code === undefined ? undefined : byCode[e.code];
  if (fromCode !== undefined) return fromCode;
  return e.key === undefined ? undefined : byKey[e.key.toLowerCase()];
}

/** 拡大 / 縮小の操作名（Webview 内で完結） */
export type ZoomAction = 'zoomIn' | 'zoomOut' | 'zoomReset';

/**
 * Ctrl（+ Shift）+ 物理キーからの対応。US 配列の `+` は Shift+= なので Shift は見ない。
 * JIS 配列の `+` は Shift+; だが `Semicolon` はここに入れない（Ctrl+; を奪わないため）。`key` の保険で拾う
 */
export const ZOOM_OPS_BY_CODE: Readonly<Record<string, ZoomAction>> = {
  Equal: 'zoomIn',
  NumpadAdd: 'zoomIn',
  Minus: 'zoomOut',
  NumpadSubtract: 'zoomOut',
  Digit0: 'zoomReset',
  Numpad0: 'zoomReset',
};

/** Ctrl（+ Shift）+ `KeyboardEvent.key` からの対応。`code` が取れないときと JIS 配列の `+`（Shift+;）の保険 */
export const ZOOM_OPS_BY_KEY: Readonly<Record<string, ZoomAction>> = {
  '+': 'zoomIn',
  '=': 'zoomIn',
  '-': 'zoomOut',
  _: 'zoomOut',
  '0': 'zoomReset',
};

/**
 * その打鍵が拡大 / 縮小かを返す。該当しなければ undefined。
 * Ctrl 必須・Alt / Meta が混ざれば対象外・Shift は許す（配列によって `+` に Shift が要るため）。
 * ctrlOpOf の後に見る（Ctrl 単独 / Ctrl+Shift の構造操作が先）
 */
export function zoomOpOf(e: KeyLike): ZoomAction | undefined {
  if (!e.ctrlKey || e.altKey || e.metaKey) return undefined;
  const fromCode = e.code === undefined ? undefined : ZOOM_OPS_BY_CODE[e.code];
  if (fromCode !== undefined) return fromCode;
  return e.key === undefined ? undefined : ZOOM_OPS_BY_KEY[e.key];
}

/**
 * その打鍵が配置の切り替え（修飾なしの F2 / F3 / F4）かを返す。該当しなければ undefined。
 * 修飾キー（Ctrl / Alt / Meta / Shift）がどれか 1 つでも押されていれば対象外。
 */
export function plainOpOf(e: KeyLike): AlignOpName | undefined {
  if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return undefined;
  const fromCode = e.code === undefined ? undefined : PLAIN_OPS_BY_CODE[e.code];
  if (fromCode !== undefined) return fromCode;
  return e.key === undefined ? undefined : PLAIN_OPS_BY_KEY[e.key.toLowerCase()];
}
