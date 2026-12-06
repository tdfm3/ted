/**
 * 正準形シリアライザ（純粋関数）。
 *
 * 体裁はパディング無しの最小形（`| a | b |` / `| --- | :---: | ---: |`）。列幅を揃えないのは、
 * 全角文字で列がずれるうえ 1 セルの変更で表全体の行が差分になるため（計画 2.2 節）。
 * 配置は列ごとに元の表から引き継ぎ、新しい列は `none`（`---`）。
 *
 * parse.ts の unescapeCell と対で `unescapeCell(escapeCell(v)) === v` が全ての v で成り立つ
 * （`<br>` を文字として含む値だけが例外で、検査の規則 TED006 が警告する）。
 */

import type { Alignment } from '../table/alignment';
import type { Table } from '../table/table';

const SEPARATOR: Record<Alignment, string> = {
  none: '---',
  left: ':---',
  center: ':---:',
  right: '---:',
};

/** セル内容を行へ書ける形にする（`|` を退避し、改行を `<br>` にする） */
export function escapeCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
}

/** 1 行分（`| a | b |`。空セルは `|  |`） */
function formatRow(cells: readonly string[]): string {
  return `| ${cells.map(escapeCell).join(' | ')} |`;
}

/** 区切り行（列ごとの配置） */
export function formatSeparator(alignments: readonly Alignment[]): string {
  return `| ${alignments.map((a) => SEPARATOR[a]).join(' | ')} |`;
}

/** 表の正準形（LF 区切り・末尾に改行を付けない） */
export function formatTable(table: Table): string {
  const out: string[] = [];
  out.push(formatRow(table.rows[0] ?? []));
  out.push(formatSeparator(table.alignments));
  for (let r = 1; r < table.rows.length; r++) out.push(formatRow(table.rows[r]!));
  return out.join('\n');
}
