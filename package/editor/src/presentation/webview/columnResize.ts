import {
  CELL_BORDER_PX,
  CELL_PAD_X_PX,
  clampColWidth,
  colWidthCss,
  fitColWidth,
  handleHitAt,
  HIT_PX,
  maxColWidthPx,
  minColWidthPx,
  toBaseWidth,
} from './colwidth';
import { byId, input, type Context } from './dom';
import { autoGrow, focusInput, positionInput } from './inputBox';

/**
 * 列の幅（見た目だけの状態・AGENTS.md 規約 21）。th.col の右端（::after・HIT_PX）の pointerdown でドラッグし、
 * dblclick で内容に合わせる。幅は外殻の <style id="ted-colwidth"> 1 本に書く（td ごとの inline style にしない）。
 * 計算は colwidth.ts（DOM を使わない）。
 */

/** セルの font-size（拡大率込みの px）。列幅の下限 / 上限の基準 */
function cellFontPx(): number {
  const el = document.querySelector<HTMLElement>('#ted-root td') ?? input();
  if (el === null) return 13;
  const px = Number.parseFloat(getComputedStyle(el).fontSize);
  return Number.isFinite(px) && px > 0 ? px : 13;
}

/** columnWidths を <style id="ted-colwidth"> へ反映する（#ted-root の外なので update で消えない） */
export function applyColWidths(ctx: Context): void {
  const style = byId('ted-colwidth');
  if (style !== null) style.textContent = colWidthCss(ctx.state.columnWidths);
  positionInput(ctx);
  if (ctx.state.editing) autoGrow(ctx);
}

function setColWidth(ctx: Context, c: number, basePx: number): void {
  ctx.state.columnWidths.set(c, basePx);
  applyColWidths(ctx);
}

/** すべての列の幅を自動へ戻す（パレットの ted.resetColumnWidths） */
export function resetColumnWidths(ctx: Context): void {
  ctx.state.columnWidths = new Map();
  applyColWidths(ctx);
}

/**
 * 列 c の幅を内容に合わせる（列内の全セルの最長行を実測。見出し行は bold）。
 * 計測は #ted-measure（不可視・white-space: pre・セルと同じフォント）で行い、結果は 100% 換算で持つ
 */
export function fitColumn(ctx: Context, c: number): void {
  const measure = byId('ted-measure');
  if (measure === null) return;
  const widths: number[] = [];
  document.querySelectorAll<HTMLElement>(`#ted-root td[data-c="${c}"]`).forEach((td) => {
    const bold = td.dataset['r'] === '0';
    measure.style.fontWeight = bold ? 'bold' : 'normal';
    for (const line of (td.dataset['v'] ?? '').split('\n')) {
      measure.textContent = line;
      widths.push(measure.getBoundingClientRect().width);
    }
  });
  measure.textContent = '';
  const fontPx = cellFontPx();
  const fitted = clampColWidth(fitColWidth(widths, CELL_PAD_X_PX, CELL_BORDER_PX), minColWidthPx(fontPx), maxColWidthPx(fontPx));
  setColWidth(ctx, c, Math.round(toBaseWidth(fitted, ctx.state.zoom)));
}

/** th.col の右端（HIT_PX）を押したか。押した列番号を返す（外なら null） */
function colGripAt(e: MouseEvent): number | null {
  const th = (e.target as Element | null)?.closest<HTMLElement>('#ted-root th.col[data-c]');
  if (!th) return null;
  const rect = th.getBoundingClientRect();
  if (handleHitAt(e.clientX, rect.left, rect.right, HIT_PX) !== 'right') return null;
  return Number(th.dataset['c'] ?? '-1');
}

function endResize(ctx: Context): void {
  if (ctx.state.resizing === null) return;
  ctx.state.resizing = null;
  document.documentElement.classList.remove('ted-resizing');
  positionInput(ctx);
  focusInput();
}

/** 列の幅の受け口（pointerdown・pointermove・pointerup・pointercancel・ウィンドウの blur・dblclick）を登録する */
export function installColumnResize(ctx: Context): void {
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (e.button !== 0) return;
      const c = colGripAt(e);
      if (c === null || c < 0) return;
      // 文字選択を始めない・フォーカスを入力欄から奪わない（編集中でも幅は変えられ、確定はしない）。セル選択のハンドラへも流さない
      e.preventDefault();
      e.stopPropagation();
      const th = document.querySelector<HTMLElement>(`#ted-root th.col[data-c="${c}"]`);
      if (th === null) return;
      ctx.state.resizing = { column: c, startX: e.clientX, startWidth: toBaseWidth(th.getBoundingClientRect().width, ctx.state.zoom) };
      document.documentElement.classList.add('ted-resizing');
    },
    { capture: true }
  );

  // document に登録する（th は update で差し替わり得る）。ポインタが外へ出ても pointerup / pointercancel / blur で必ず終える
  document.addEventListener('pointermove', (e) => {
    const resizing = ctx.state.resizing;
    if (resizing === null) return;
    const fontPx = cellFontPx();
    const next = clampColWidth(
      resizing.startWidth + (e.clientX - resizing.startX) / ctx.state.zoom,
      Math.round(toBaseWidth(minColWidthPx(fontPx), ctx.state.zoom)),
      Math.round(toBaseWidth(maxColWidthPx(fontPx), ctx.state.zoom))
    );
    setColWidth(ctx, resizing.column, next);
  });
  const end = (): void => endResize(ctx);
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', end);
  window.addEventListener('blur', end);

  document.addEventListener(
    'dblclick',
    (e) => {
      const c = colGripAt(e);
      if (c === null || c < 0) return;
      e.preventDefault();
      e.stopPropagation();
      fitColumn(ctx, c);
      focusInput();
    },
    { capture: true }
  );
}
