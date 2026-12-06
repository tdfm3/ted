import type { Context } from './dom';
import { autoGrow, positionInput } from './inputBox';
import { nextZoom } from './zoom';

/**
 * 拡大率（見た目だけの状態・AGENTS.md 規約 21）と、設定（ted.fontFamily / ted.fontSize）の反映。
 * どちらも CSS 変数だけを差し替え、外殻を作り直さない。設定の値は style.setProperty でだけ適用する（規約 22）。
 * 次の拡大率の計算は zoom.ts（DOM を使わない）。
 */

/** 拡大率を反映する。セルと入力欄の font-size と手動の列幅（calc）が追随する */
function setZoom(ctx: Context, next: number): void {
  ctx.state.zoom = next;
  document.documentElement.style.setProperty('--ted-zoom', String(next));
  positionInput(ctx);
  if (ctx.state.editing) autoGrow(ctx);
}

/** 拡大（1）/ 縮小（-1）/ 100% に戻す（0） */
export function zoomBy(ctx: Context, dir: 1 | -1 | 0): void {
  setZoom(ctx, nextZoom(ctx.state.zoom, dir));
}

/** 設定（ted.fontFamily / ted.fontSize）の反映。外殻は作り直さず CSS 変数だけ差し替える */
export function applyStyle(ctx: Context, fontFamily: string, fontSize: number): void {
  const root = document.documentElement.style;
  root.setProperty('--ted-font-family', fontFamily);
  root.setProperty('--ted-font-size', `${fontSize}px`);
  positionInput(ctx);
  if (ctx.state.editing) autoGrow(ctx);
}

/** Ctrl+ホイールの受け口を登録する。document の wheel は既定で passive なので明示して preventDefault する */
export function installZoom(ctx: Context): void {
  document.addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      if (e.deltaY === 0) return;
      zoomBy(ctx, e.deltaY < 0 ? 1 : -1);
    },
    { capture: true, passive: false }
  );
}
