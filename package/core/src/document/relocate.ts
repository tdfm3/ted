/**
 * 書き戻す表の再照合（純粋関数）。
 *
 * 同定にテキストだけでなく内容（table）も使うのは、保存時に外部の整形拡張
 * （Markdown All in One の表整形・Prettier 等）が列幅を組み直すことがあるため。
 * 体裁が変わっても内容（行の並びと配置）が同じなら同じ表と見なす。
 */

import type { Table } from '../table/table';
import { locateTables, type TableLocation } from './locate';
import type { ExistingOrigin } from './origin';

/** 文書のテキストの改行を LF にそろえる（表の元のテキストの比較は LF 基準で行う） */
function toLf(text: string): string {
  return text.replace(/\r\n/g, '\n');
}

function sameTable(location: TableLocation, table: Table): boolean {
  return location.table.equals(table);
}

/**
 * 書き戻す表を文書の中で見つけ直す。上から順に試す。
 * 1) 覚えている行に、同じテキストの表がある
 * 2) 覚えている行に、同じ内容の表がある＝体裁だけが外部の整形拡張で変わった場合
 * 3) 文書中に同じテキストの表がちょうど 1 つ（行がずれた場合）
 * 4) 文書中に同じ内容の表がちょうど 1 つ（行がずれ、かつ体裁も変わった場合）
 * 5) それ以外は null（テキスト側で中身を書き換えられた等。利用者に開き直してもらう）
 */
export function relocate(text: string, origin: ExistingOrigin): TableLocation | null {
  const tables = locateTables(text);
  const want = toLf(origin.raw);

  const sameLineRaw = tables.find((t) => t.startLine === origin.startLine && toLf(t.raw) === want);
  if (sameLineRaw !== undefined) return sameLineRaw;

  const sameLineTable = tables.find((t) => t.startLine === origin.startLine && sameTable(t, origin.table));
  if (sameLineTable !== undefined) return sameLineTable;

  const byRaw = tables.filter((t) => toLf(t.raw) === want);
  if (byRaw.length === 1) return byRaw[0]!;

  const byTable = tables.filter((t) => sameTable(t, origin.table));
  if (byTable.length === 1) return byTable[0]!;

  return null;
}
