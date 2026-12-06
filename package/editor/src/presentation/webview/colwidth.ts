/**
 * 列幅の手動変更（純粋部・Webview と vitest が共有する）。
 * @ted/core も zod も import しない（webview バンドルへ余計なものを含めない。columnSelection.ts と同じ理由）。
 *
 * 列幅は「見た目だけの状態」で、Webview が列番号 → px（拡大率 100% 換算の列の外側幅）の対応を持つ。
 * host へは送らず、モデル・Markdown・globalState にも載せない。
 * 適用は外殻の `<style id="ted-colwidth">` 1 本の中身の書き換え（td ごとの inline style にしない。判断 5）。
 * `#ted-root` の外にあるので host の update（innerHTML 差し替え）で消えず、
 * 列数が変わる update のときだけ Webview が捨てる（Ctrl+M の範囲と同じ規則・AGENTS.md 規約 18 / 20）。
 *
 * 幅の定数は view.ts の GRID_CSS（`td { min-width: 6em; padding: 2px 6px; border: 1px }`）と一致させる（view.test.ts が突合）。
 */

/** td の `min-width: 6em`（GRID_CSS）。列の外側幅の下限はこれ + padding + 罫線 */
export const CELL_MIN_EM = 6;
/** td の左右 padding の合計（`padding: 2px 6px`） */
export const CELL_PAD_X_PX = 12;
/** 左右の罫線の合計（`border: 1px solid`。border-collapse でも外側幅の計算には 2 を見込む） */
export const CELL_BORDER_PX = 2;
/**
 * 内容に合わせる幅の安全弁（em）。「上限なし」の要望は 40 文字が目的で、数千文字の 1 行で数万 px の列を作ると
 * `scroll-snap-type: mandatory` がスナップ領域より広い列で荒れる
 */
export const COL_MAX_EM = 200;
/** 列ラベル右端の当たり判定の幅（`th.col::after` の width と一致。view.test.ts が突合） */
export const HIT_PX = 6;

/** 列の外側幅の下限（px）。fontPx はセルの font-size（拡大率込み） */
export function minColWidthPx(fontPx: number): number {
  return Math.round(CELL_MIN_EM * fontPx + CELL_PAD_X_PX + CELL_BORDER_PX);
}

/** 列の外側幅の上限（px・安全弁） */
export function maxColWidthPx(fontPx: number): number {
  return Math.round(COL_MAX_EM * fontPx + CELL_PAD_X_PX + CELL_BORDER_PX);
}

/**
 * 列ラベルの中のどこを押したか。右端 hitPx の内側なら 'right'（幅の変更の開始）、それ以外は null。
 * 左端（前の列の幅）は持たない（将来拡張）
 */
export function handleHitAt(clientX: number, left: number, right: number, hitPx: number): 'right' | null {
  if (right <= left) return null;
  return clientX >= right - hitPx && clientX <= right ? 'right' : null;
}

/** ドラッグ / 計測で得た幅を整数化して下限・上限に収める */
export function clampColWidth(px: number, minPx: number, maxPx: number): number {
  const v = Math.round(px);
  if (!Number.isFinite(v)) return minPx;
  return Math.min(Math.max(v, minPx), maxPx);
}

/**
 * 内容に合わせる幅（外側幅）。列内の各行を測った幅の最大値を切り上げ、padding と罫線を足す。
 * 空配列は 0（呼び出し側が clampColWidth で下限へ寄せる）
 */
export function fitColWidth(lineWidths: readonly number[], padPx: number, borderPx: number): number {
  if (lineWidths.length === 0) return 0;
  let max = 0;
  for (const w of lineWidths) if (w > max) max = w;
  return Math.ceil(max) + padPx + borderPx;
}

/** 実測した px を拡大率 100% 換算にする（CSS は calc(W * var(--ted-zoom)) で戻す）。zoom が 0 以下なら換算しない */
export function toBaseWidth(px: number, zoom: number): number {
  return zoom > 0 ? px / zoom : px;
}

/**
 * update 後の列幅。列数が変わっていれば全部捨てる（列の追加 / 切り取り / 貼り付け / Undo で列番号がずれるため）。
 * 同じなら同じ内容の新しい Map を返す（入力は変えない）
 */
export function dropWidthsOnColChange(
  widths: ReadonlyMap<number, number>,
  prevCols: number,
  cols: number
): Map<number, number> {
  return prevCols === cols ? new Map(widths) : new Map<number, number>();
}

/**
 * `<style id="ted-colwidth">` の中身。列番号の昇順（決定論）。
 * th.col（border-box）と td（content-box）で同じ width を書くと padding + 罫線の分だけ列の制約が食い違うため、
 * 両方を border-box にして「列の外側幅」で揃える。max-width の上書きで GRID_CSS の 24em は効かなくなる。
 * `* var(--ted-zoom)` で拡大率に連動させる（拡大しても「40 文字が 1 行」の関係が保たれる）
 */
export function colWidthCss(widths: ReadonlyMap<number, number>): string {
  const cols = [...widths.keys()].sort((a, b) => a - b);
  const lines: string[] = [];
  for (const c of cols) {
    const w = widths.get(c);
    if (w === undefined) continue;
    const v = `calc(${w}px * var(--ted-zoom))`;
    lines.push(
      `#ted-root th.col[data-c="${c}"], #ted-root td[data-c="${c}"] { box-sizing: border-box; width: ${v}; min-width: ${v}; max-width: ${v}; }`
    );
  }
  return lines.join('\n');
}
