/**
 * 一時的な拡大 / 縮小の純粋部（Webview と vitest が共有する）。
 * 拡大率は Webview の変数と CSS 変数 `--ted-zoom` だけが持つ「見た目だけの状態」で、
 * host へ送らず記憶もしない（ビューを閉じて開き直すと 100% に戻る）。
 * セル（td）と入力欄（#ted-input）の font-size に掛かり、em 単位の列幅と手動の列幅（calc）が追随する。
 * 行 / 列ラベル・下部バーの大きさは変えない（固定 px の不変条件・AGENTS.md 規約 23）。
 */

export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 2;
export const ZOOM_STEP = 0.1;

/** 次の拡大率。dir が 0 なら 100% へ戻す。小数 1 桁へ丸め、範囲に収める（端では止まる） */
export function nextZoom(current: number, dir: 1 | -1 | 0): number {
  if (dir === 0) return 1;
  const base = Number.isFinite(current) ? current : 1;
  const next = Math.round((base + dir * ZOOM_STEP) * 10) / 10;
  return Math.min(Math.max(next, ZOOM_MIN), ZOOM_MAX);
}
