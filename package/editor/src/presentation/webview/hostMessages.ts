import type { ExecMessage, HostToWebview } from '../host/protocol';
import { commitEdit } from './cellEditor';
import { applyColWidths, fitColumn, resetColumnWidths } from './columnResize';
import { selectAllOnGrid, setCursor, toggleSelectionOnGrid } from './cursor';
import { byId, gridSize, toast, type Context } from './dom';
import { focusInput } from './inputBox';
import { afterGridUpdate } from './state';
import { applyStyle, zoomBy } from './zoomControl';

/** exec（コマンドパレットなどからの依頼）で何をするか */
export type ExecStep =
  | { readonly kind: 'none' }
  /** 編集中の取り消し / やり直しは、入力欄の中の文字に効かせる */
  | { readonly kind: 'inputUndo' }
  | { readonly kind: 'inputRedo' }
  /** 選択中の取り消し / やり直しは、host の編集セッションへ回す */
  | { readonly kind: 'hostUndo' }
  | { readonly kind: 'hostRedo' }
  /** 書き戻し。編集中なら確定してから頼む */
  | { readonly kind: 'save'; readonly close: boolean; readonly commitFirst: boolean }
  | { readonly kind: 'commitEdit' }
  | { readonly kind: 'toggleSelection' }
  | { readonly kind: 'selectAllColumns' }
  | { readonly kind: 'zoom'; readonly direction: 1 | -1 | 0 }
  | { readonly kind: 'fitColumn' }
  | { readonly kind: 'resetColumnWidths' };

/**
 * exec の依頼と、その時の状態から何をするかを決める（DOM を使わない）。
 * - endEdit（ビューが非アクティブになった）：編集中のまま取り残されないよう確定する。ただし変換中は確定しない
 *   （変換候補ウィンドウへ移った瞬間に来ることがあるため。AGENTS.md 規約 15・17）
 * - toggleRange・selectAll（パレット / 利用者のキーバインドから。打鍵の Ctrl+M・Ctrl+A は keydown が直接受ける）は、編集中は何もしない
 * - fitColumn・resetColumnWidths（パレットから）は現在の列の幅を内容に合わせる / すべての列の幅を自動へ戻す
 */
export function execAction(action: ExecMessage['action'], state: { readonly editing: boolean; readonly composing: boolean }): ExecStep {
  switch (action) {
    case 'undo':
      return { kind: state.editing ? 'inputUndo' : 'hostUndo' };
    case 'redo':
      return { kind: state.editing ? 'inputRedo' : 'hostRedo' };
    case 'apply':
      return { kind: 'save', close: false, commitFirst: state.editing };
    case 'applyClose':
      return { kind: 'save', close: true, commitFirst: state.editing };
    case 'endEdit':
      return state.editing && !state.composing ? { kind: 'commitEdit' } : { kind: 'none' };
    case 'toggleRange':
      return state.editing ? { kind: 'none' } : { kind: 'toggleSelection' };
    case 'selectAll':
      return state.editing ? { kind: 'none' } : { kind: 'selectAllColumns' };
    case 'zoomIn':
      return { kind: 'zoom', direction: 1 };
    case 'zoomOut':
      return { kind: 'zoom', direction: -1 };
    case 'zoomReset':
      return { kind: 'zoom', direction: 0 };
    case 'fitColumn':
      return { kind: 'fitColumn' };
    case 'resetColumnWidths':
      return { kind: 'resetColumnWidths' };
  }
}

/**
 * host からのメッセージ（update・toast・style・exec）の受け口。
 * 表示は host から届く update の DOM パッチ（#ted-root の innerHTML 差し替え）。
 * host から届くものは検証しない（拡張自身が送るもののため）。
 */
export function installHostMessages(ctx: Context): void {
  window.addEventListener('message', (e: MessageEvent) => {
    const msg = e.data as HostToWebview;
    if (msg.type === 'update') {
      const x = window.scrollX;
      const y = window.scrollY;
      const root = byId('ted-root');
      if (root) root.innerHTML = msg.bodyHtml;
      window.scrollTo(x, y);
      // 列数が変わる更新（列の追加 / 切り取り / 貼り付け / Undo）では、列の範囲と手動の列幅を捨てる（state.ts の afterGridUpdate）。
      // 同じ列数なら <style> は外にあるので何もしなくても効き続ける
      const { widthsChanged } = afterGridUpdate(ctx.state, gridSize().cols);
      if (widthsChanged) applyColWidths(ctx);
      setCursor(ctx, msg.cursor, false);
      if (!ctx.state.editing) focusInput();
    } else if (msg.type === 'toast') {
      toast(msg.text);
    } else if (msg.type === 'style') {
      applyStyle(ctx, msg.fontFamily, msg.fontSize);
    } else if (msg.type === 'exec') {
      const step = execAction(msg.action, ctx.state);
      switch (step.kind) {
        case 'none':
          break;
        case 'inputUndo':
          document.execCommand('undo');
          break;
        case 'inputRedo':
          document.execCommand('redo');
          break;
        case 'hostUndo':
          ctx.post({ type: 'undo' });
          break;
        case 'hostRedo':
          ctx.post({ type: 'redo' });
          break;
        case 'save':
          if (step.commitFirst) commitEdit(ctx);
          ctx.post({ type: 'save', close: step.close });
          break;
        case 'commitEdit':
          commitEdit(ctx);
          break;
        case 'toggleSelection':
          toggleSelectionOnGrid(ctx);
          break;
        case 'selectAllColumns':
          selectAllOnGrid(ctx);
          break;
        case 'zoom':
          zoomBy(ctx, step.direction);
          break;
        case 'fitColumn':
          fitColumn(ctx, ctx.state.cursor.column);
          break;
        case 'resetColumnWidths':
          resetColumnWidths(ctx);
          break;
      }
    }
  });
}
