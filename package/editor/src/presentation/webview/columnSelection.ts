/**
 * Ctrl+M / Ctrl+A の列範囲（純粋部・Webview と vitest が共有する）。
 * anchor（範囲の起点の列番号）と現在の列から、表示（淡青）と host へのミラーに使う列番号の並びを求める。
 * @ted/core も zod も import しない（webview バンドルへ余計なものを含めない）。
 *
 * 範囲の状態は 2 つで排他:
 * - selectionAnchor（Ctrl+M）: 起点と現在の列の区間 = selectionColumns(anchor, cursor.column)
 * - allColumnsSelected（Ctrl+A）: 全列 = allColumns(cols)。起点の方式は区間しか表せず、カーソルを動かさずに全列を選ぶには状態が 1 つ要る
 * 解除の規則は両方同じ: Esc / セルのクリック / もう一度 Ctrl+M / 矢印での移動（全列の範囲は折りたたまれて移動だけ起きる）/
 * 列数が変わる update（host も `EditSession` で同じ規則・AGENTS.md 規約 19）。host は cursor のミラーに同梱される
 * selection（列番号の並び）だけを受けるので、どちらの状態かを知らない。
 */

/** 全列（0 〜 cols-1）。Ctrl+A の範囲。cols が 0 なら空 */
export function allColumns(cols: number): number[] {
  const out: number[] = [];
  for (let c = 0; c < cols; c++) out.push(c);
  return out;
}

/** anchor と現在の列の間（両端含む）の列番号を昇順で返す。anchor が無ければ undefined */
export function selectionColumns(anchor: number | null, cursorColumn: number): number[] | undefined {
  if (anchor === null) return undefined;
  const lo = Math.min(anchor, cursorColumn);
  const hi = Math.max(anchor, cursorColumn);
  const out: number[] = [];
  for (let c = lo; c <= hi; c++) out.push(c);
  return out;
}

/** anchor が表の列数の外に出ていれば解除する（列の切り取り / Undo の後）。列数 0 なら常に null */
export function clampAnchor(anchor: number | null, cols: number): number | null {
  if (anchor === null) return null;
  return anchor >= 0 && anchor < cols ? anchor : null;
}
