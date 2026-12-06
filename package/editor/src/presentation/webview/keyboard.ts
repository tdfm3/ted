import type { TableOpName } from '../host/protocol';
import { cancelEdit, commitEdit, startEdit, startEditByComposition } from './cellEditor';
import { clearSelectionOnGrid, move, selectAllOnGrid, toggleSelectionOnGrid } from './cursor';
import { cellValue, type Context } from './dom';
import { ctrlOpOf, inputTypeOpOf, plainOpOf, zoomOpOf, type KeyLike } from './keymap';
import { setCellMessage } from './outgoing';
import { hasSelection } from './state';
import { zoomBy } from './zoomControl';

/**
 * キー入力の判定と受け口。判定の関数（captureKeyAction・keydownAction・beforeInputOp）は DOM を使わず、
 * キーとその時の状態から何をするかを決める（vitest から直接確かめる）。受け口の登録（installKeyboard）は、
 * 返った値に従って DOM と状態を動かし、preventDefault を呼ぶ。モジュールを読み込んだだけでは DOM に触れない。
 *
 * KeyboardEvent はスプレッドで複製しない（key / code / 修飾キーはプロトタイプ側のアクセサなので落ちる。AGENTS.md 規約 13）。
 * 判定には KeyboardEvent をそのまま渡す（KeyInput の形を満たす）。
 */

/** 判定に使うキーの値（KeyboardEvent がそのまま渡せる） */
export interface KeyInput extends KeyLike {
  isComposing?: boolean;
  keyCode?: number;
}

/** 日本語入力の変換中の打鍵か（変換中の Enter / Esc / F キーは IME のもの） */
export function isComposingKey(e: KeyInput): boolean {
  return e.isComposing === true || e.keyCode === 229 || e.key === 'Process';
}

/**
 * capture 段階の keydown（構造操作・配置・列の範囲・拡大縮小）で何をするか。
 * 入力欄・下部バーのどこにフォーカスがあっても同じように効かせるため、capture 段階で受ける。
 * none 以外は、受け口が preventDefault と stopPropagation を呼ぶ。
 * - 拡大 / 縮小（Ctrl+= / - / 0）は Webview 内で完結し、表に触れないので編集中でも効く。変換中は日本語入力のもの
 * - セルの編集中は、入力欄の既定の動き（Ctrl+A の全選択・単語削除など）に任せる。表の構造も配置も変えない
 * - 選択中に変換が始まっている状態での F キーは日本語入力のもの（配置は変えない）
 * - Ctrl+M（列の範囲）と Ctrl+A（全列）は Webview 内で完結する（範囲の状態は Webview が持つ）
 * keydown で判定できない Ctrl 打鍵（key='Process' で code も無い）は日本語入力の変換キーなので、そのまま渡す。
 */
export type CaptureKeyAction =
  | { readonly kind: 'none' }
  | { readonly kind: 'zoom'; readonly direction: 1 | -1 | 0 }
  | { readonly kind: 'toggleSelection' }
  | { readonly kind: 'selectAllColumns' }
  | { readonly kind: 'op'; readonly name: TableOpName };

export function captureKeyAction(e: KeyInput, editing: boolean): CaptureKeyAction {
  if (e.ctrlKey && ctrlOpOf(e) === undefined) {
    const zoom = zoomOpOf(e);
    if (zoom !== undefined) {
      if (isComposingKey(e)) return { kind: 'none' };
      return { kind: 'zoom', direction: zoom === 'zoomIn' ? 1 : zoom === 'zoomOut' ? -1 : 0 };
    }
  }
  const name = e.ctrlKey ? ctrlOpOf(e) : plainOpOf(e);
  if (name === undefined) return { kind: 'none' };
  if (editing) return { kind: 'none' };
  if (!e.ctrlKey && isComposingKey(e)) return { kind: 'none' };
  if (name === 'toggleRange') return { kind: 'toggleSelection' };
  if (name === 'selectAll') return { kind: 'selectAllColumns' };
  return { kind: 'op', name };
}

/** 通常の keydown（移動・編集の開始と終わり・空にする・範囲の解除）で何をするか */
export type KeydownAction =
  | { readonly kind: 'none' }
  | { readonly kind: 'move'; readonly rows: number; readonly columns: number }
  | { readonly kind: 'commitEdit'; readonly rows: number; readonly columns: number }
  | { readonly kind: 'cancelEdit' }
  /** 現在のセルの値から編集を始める（Enter） */
  | { readonly kind: 'editCell' }
  /** 空の値から編集を始める（印字キー。その 1 文字は入力欄の既定の動きで入る） */
  | { readonly kind: 'typeIntoCell' }
  /** 日本語入力の変換が始まった。入力欄の value と選択範囲に触らずに編集へ移る */
  | { readonly kind: 'editByComposition' }
  /** 範囲（Ctrl+M / Ctrl+A）があれば範囲の列をまとめて空にする（host の clearCols） */
  | { readonly kind: 'clearColumns' }
  /** 範囲が無ければ現在のセルだけを空にする */
  | { readonly kind: 'clearCell' }
  | { readonly kind: 'clearSelection' };

/** 判定の結果と、受け口が preventDefault を呼ぶかどうか */
export interface KeydownDecision {
  readonly action: KeydownAction;
  readonly preventDefault: boolean;
}

/** 判定に使う、その時の状態 */
export interface KeydownContext {
  /** セルの編集中か */
  readonly editing: boolean;
  /** 列の範囲を付けているか */
  readonly hasSelection: boolean;
  /** 下部バー（ボタン）にフォーカスがあるか */
  readonly inBar: boolean;
}

const NONE: KeydownDecision = { action: { kind: 'none' }, preventDefault: false };

function done(action: KeydownAction): KeydownDecision {
  return { action, preventDefault: true };
}

/**
 * 通常の keydown（bubble 段階）で何をするか。
 * - 修飾キーつきは host（contributes.keybindings）の領分。Ctrl+Z 等は host から exec で届く
 * - 下部バーのボタンにフォーカスがあるときは素通り（Enter / Space の既定の動きを殺さない）
 * - 編集中：変換中の Enter / Esc は IME のもの。Shift+Enter はセル内の改行（textarea の既定）。矢印などはキャレットの移動
 * - 選択中：変換の開始と印字キーは、そのまま編集へ移る（preventDefault しないので文字が入力欄へ落ちる）
 */
export function keydownAction(e: KeyInput, context: KeydownContext): KeydownDecision {
  if (e.ctrlKey || e.altKey || e.metaKey) return NONE;
  if (context.inBar) return NONE;

  if (context.editing) {
    if (isComposingKey(e)) return NONE;
    switch (e.key) {
      case 'Enter':
        if (e.shiftKey) return NONE;
        return done({ kind: 'commitEdit', rows: 1, columns: 0 });
      case 'Tab':
        return done({ kind: 'commitEdit', rows: 0, columns: e.shiftKey ? -1 : 1 });
      case 'Escape':
        return done({ kind: 'cancelEdit' });
      default:
        return NONE;
    }
  }

  if (isComposingKey(e)) return { action: { kind: 'editByComposition' }, preventDefault: false };
  switch (e.key) {
    case 'ArrowRight':
      return done({ kind: 'move', rows: 0, columns: 1 });
    case 'ArrowLeft':
      return done({ kind: 'move', rows: 0, columns: -1 });
    case 'ArrowDown':
      return done({ kind: 'move', rows: 1, columns: 0 });
    case 'ArrowUp':
      return done({ kind: 'move', rows: -1, columns: 0 });
    case 'Tab':
      return done({ kind: 'move', rows: 0, columns: e.shiftKey ? -1 : 1 });
    case 'Enter':
      return done({ kind: 'editCell' });
    case 'Delete':
    case 'Backspace':
      return done(context.hasSelection ? { kind: 'clearColumns' } : { kind: 'clearCell' });
    case 'Escape':
      if (!context.hasSelection) return NONE;
      return done({ kind: 'clearSelection' });
    default:
      if (e.key !== undefined && e.key.length === 1) return { action: { kind: 'typeIntoCell' }, preventDefault: false };
      return NONE;
  }
}

/**
 * beforeinput（keydown の保険）で送る構造操作。日本語入力が有効なとき、隠した入力欄への Ctrl+BackSpace / Ctrl+Delete は
 * keydown が IME に食われて届かないことがある。その場合でも入力欄の編集操作としては成立するので、ここで受ける。
 * 編集中は入力欄の既定の動き（単語の削除）に任せる。undefined 以外は、受け口が preventDefault と stopPropagation を呼ぶ
 */
export function beforeInputOp(inputType: string | undefined, editing: boolean): TableOpName | undefined {
  if (editing) return undefined;
  return inputTypeOpOf(inputType);
}

/**
 * キーの受け口を登録する。capture 段階の keydown（構造操作・配置・列の範囲・拡大縮小）、
 * beforeinput（keydown の保険）、通常の keydown（移動・編集の開始と終わり・空にする・範囲の解除）。
 * keyup での拾い直しは撤去した。`{ ...e }` のスプレッドで key / code が落ちて一度も働いておらず、
 * 日本語入力が Ctrl+BackSpace を取るときは keydown 自体が届かないので、拾い直せるものも無い（Phase 1 計画 10.9 節）。
 * beforeinput は、keydown 側で処理できたときは preventDefault しているため発火せず、二重にはならない。
 */
export function installKeyboard(ctx: Context): void {
  document.addEventListener(
    'keydown',
    (e) => {
      const action = captureKeyAction(e, ctx.state.editing);
      if (action.kind === 'none') return;
      e.preventDefault();
      e.stopPropagation();
      switch (action.kind) {
        case 'zoom':
          zoomBy(ctx, action.direction);
          break;
        case 'toggleSelection':
          toggleSelectionOnGrid(ctx); // Ctrl+M は Webview 内で完結（host へ送らない）
          break;
        case 'selectAllColumns':
          selectAllOnGrid(ctx); // Ctrl+A も同様
          break;
        case 'op':
          ctx.post({ type: 'op', name: action.name });
          break;
      }
    },
    { capture: true }
  );

  document.addEventListener(
    'beforeinput',
    (e) => {
      const name = beforeInputOp((e as InputEvent).inputType, ctx.state.editing);
      if (name === undefined) return;
      e.preventDefault();
      e.stopPropagation();
      ctx.post({ type: 'op', name });
    },
    { capture: true }
  );

  document.addEventListener('keydown', (e) => {
    // 修飾キーつきは host（contributes.keybindings）の領分。判定でも none になるが、下部バーの問い合わせより先に返す（作業前と同じ）
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const decision = keydownAction(e, {
      editing: ctx.state.editing,
      hasSelection: hasSelection(ctx.state),
      inBar: (e.target as Element | null)?.closest('#ted-bar') != null,
    });
    const action = decision.action;
    switch (action.kind) {
      case 'none':
        break;
      case 'move':
        move(ctx, action.rows, action.columns);
        break;
      case 'commitEdit':
        commitEdit(ctx, action.rows, action.columns);
        break;
      case 'cancelEdit':
        cancelEdit(ctx);
        break;
      case 'editCell':
        startEdit(ctx, cellValue(ctx.state.cursor));
        break;
      case 'typeIntoCell':
        startEdit(ctx, ''); // preventDefault しない（この 1 文字が入力欄に入る）
        break;
      case 'editByComposition':
        startEditByComposition(ctx); // 変換中は入力欄の value / 選択範囲へ触らない（1 文字目が化ける）
        break;
      case 'clearColumns':
        ctx.post({ type: 'op', name: 'clearCols' });
        break;
      case 'clearCell':
        ctx.post(setCellMessage(ctx.state.cursor, ''));
        break;
      case 'clearSelection':
        clearSelectionOnGrid(ctx); // 選択中の Esc は列の範囲指定の解除
        break;
    }
    if (decision.preventDefault) e.preventDefault();
  });
}
