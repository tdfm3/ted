import { input, type Context } from './dom';
import { autoGrow, focusInput, positionInput } from './inputBox';
import { setCursor } from './cursor';
import { setCellMessage } from './outgoing';

/**
 * セルの編集（入力欄 #ted-input）の開始・確定・取消と、日本語入力の変換。
 *
 * 入力欄の blur では確定しない。
 * 日本語入力の変換候補ウィンドウが出ると blur が飛び、しかも compositionstart より先に来ることがある。
 * そこで確定してしまうと 1 文字目だけが確定し、表示も「選択中」へ戻ってしまう。
 * 編集の終わりは Enter / Tab / Esc・他のセルのクリック・下部バーのボタン・
 * ビュー非アクティブ時の exec 'endEdit' で確実に拾えるので、blur には頼らない（AGENTS.md 規約 16）。
 */

export function startEdit(ctx: Context, initial: string): void {
  const box = input();
  if (!box || ctx.state.editing) return;
  ctx.state.editing = true;
  box.value = initial;
  box.classList.remove('hidden');
  positionInput(ctx);
  autoGrow(ctx);
  focusInput();
  box.setSelectionRange(box.value.length, box.value.length);
  ctx.post({ type: 'editing', active: true });
}

/**
 * 日本語入力の変換が始まったことによる編集開始。
 * 変換中に value や選択範囲へ触ると変換が壊れる（1 文字目が化ける）ため、
 * 表示と状態だけを切り替えて入力欄には手を出さない。
 */
export function startEditByComposition(ctx: Context): void {
  const box = input();
  if (!box || ctx.state.editing) return;
  ctx.state.editing = true;
  box.classList.remove('hidden');
  positionInput(ctx);
  autoGrow(ctx);
  ctx.post({ type: 'editing', active: true });
}

function endEdit(ctx: Context): void {
  const box = input();
  ctx.state.editing = false;
  if (box) {
    box.value = '';
    box.classList.add('hidden');
  }
  positionInput(ctx);
  ctx.post({ type: 'editing', active: false });
}

/**
 * 編集を確定する。カーソルの移動を先に伝えてから値を送るので、
 * host が返す update のカーソルと Webview の状態が食い違わない。
 */
export function commitEdit(ctx: Context, dr = 0, dc = 0): void {
  const box = input();
  if (!box || !ctx.state.editing) return;
  const value = box.value;
  const at = ctx.state.cursor;
  endEdit(ctx);
  if (dr !== 0 || dc !== 0) setCursor(ctx, { row: at.row + dr, column: at.column + dc });
  ctx.post(setCellMessage(at, value));
  focusInput();
}

/**
 * 編集の取消（Esc）。編集中は入力欄に打つだけで拡張ホストへは何も送っていないため、
 * 入力欄を捨てて隠せば元の値の表示に戻る（`setCell` を送らないことが「取消」そのもの）。
 */
export function cancelEdit(ctx: Context): void {
  if (!ctx.state.editing) return;
  endEdit(ctx);
  focusInput();
}

/**
 * 入力欄の受け口（compositionstart / compositionend / input）を登録する。
 * 変換中は state.composing が true（変換候補のウィンドウが出ると blur が飛ぶことがあり、
 * そこで確定してしまうと変換が途中で切れて 1 文字目だけ確定される。変換中は確定しない）
 */
export function installCellEditor(ctx: Context): void {
  const box = input();
  box?.addEventListener('compositionstart', () => {
    ctx.state.composing = true;
    if (!ctx.state.editing) startEditByComposition(ctx);
  });
  box?.addEventListener('compositionend', () => {
    ctx.state.composing = false;
    if (ctx.state.editing) autoGrow(ctx);
  });
  box?.addEventListener('input', () => {
    if (ctx.state.editing) autoGrow(ctx);
  });
}
