import type { CellPosition } from '@ted/core';
import type { WebviewToHost } from '../host/protocol';
import type { WebviewState } from './state';

/**
 * Webview の DOM の部品（要素の取得、格子の大きさ、トースト）と、各ファイルが共有する Context。
 * モジュールを読み込んだだけでは DOM に触れない（関数の中でだけ触れる）。
 */

/** 各ファイルが共有するもの。状態と、host へ送る口。入口（main.ts）が 1 つだけ作る */
export interface Context {
  readonly state: WebviewState;
  readonly post: (message: WebviewToHost) => void;
}

export function byId(id: string): HTMLElement | null {
  return document.getElementById(id);
}

/** セルの入力欄（#ted-input。選択中も不可視のまま現在のセルに重ねる） */
export function input(): HTMLTextAreaElement | null {
  return byId('ted-input') as HTMLTextAreaElement | null;
}

export function toast(text: string): void {
  const el = byId('ted-toast');
  if (!el) return;
  el.textContent = text;
  el.classList.add('show');
  window.setTimeout(() => el.classList.remove('show'), 3200);
}

/** 格子の行と列の数（host が描いた HTML から数える） */
export function gridSize(): { rows: number; cols: number } {
  const root = byId('ted-root');
  if (!root) return { rows: 0, cols: 0 };
  return {
    rows: root.querySelectorAll('tbody tr').length,
    cols: root.querySelectorAll('thead th.col').length,
  };
}

export function cellEl(pos: CellPosition): HTMLElement | null {
  return document.querySelector(`#ted-root td[data-r="${pos.row}"][data-c="${pos.column}"]`);
}

/** セルの生の値（data-v。表示の HTML を逆にたどらない・AGENTS.md 規約 7） */
export function cellValue(pos: CellPosition): string {
  return cellEl(pos)?.dataset['v'] ?? '';
}
