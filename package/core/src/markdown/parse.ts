/**
 * GFM パイプ表の行 → セル配列（純粋関数）。
 *
 * エスケープの規約（format.ts の escapeCell と対で決定論を成り立たせる）:
 * - `|` の直前に `\` が 1 つあれば区切りにせず、内容としての `|` として読む
 * - unescapeCell は `|` の直前の `\` を 1 つだけ除く（escapeCell は `|` の直前に 1 つだけ足す）
 * - `<br>` / `<br/>` / `<br />`（大小無視）はセル内改行として読む
 *
 * CommonMark / GFM は「`|` の直前の連続バックスラッシュの偶奇」で判定するが、本ツールは
 * 上の 1 対 1 規約を採る（`unescapeCell(escapeCell(v)) === v` を全ての v で成り立たせ、
 * 表ビューでの往復を不動点にするため）。差異は運用ガイド 3.5 節に明記する。
 */

import type { Alignment } from '../table/alignment';
import { Table } from '../table/table';

/** 行テキスト内のセル内容の範囲（UTF-16・問題パネルの Range に使う） */
export interface CellSpan {
  start: number;
  end: number;
}

/** `|` の直前に `\` があるか（区切りにしない） */
function isEscapedPipe(line: string, i: number): boolean {
  return i > 0 && line.charCodeAt(i - 1) === 92; // 92 = '\'
}

/** エスケープされていない `|` を含むか（表の行かどうかの判定に使う） */
export function hasUnescapedPipe(line: string): boolean {
  for (let i = 0; i < line.length; i++) {
    if (line.charCodeAt(i) === 124 && !isEscapedPipe(line, i)) return true; // 124 = '|'
  }
  return false;
}

function isSpace(code: number): boolean {
  return code === 32 || code === 9;
}

/** セル内容の `\|` と `<br>` を元へ戻す（表示・表の側の値にする） */
export function unescapeCell(raw: string): string {
  return raw.replace(/\\\|/g, '|').replace(/<br\s*\/?>/gi, '\n');
}

/**
 * 表の 1 行をセルへ分ける。外枠 `|` は落とし、各セルは前後の空白を落とす。
 * spans は「元の行テキスト内の、trim 後のセル内容の範囲」（問題パネルの Range に使う）。
 */
export function splitRow(line: string): { cells: string[]; spans: CellSpan[] } {
  let s = 0;
  let e = line.length;
  while (s < e && isSpace(line.charCodeAt(s))) s++;
  while (e > s && isSpace(line.charCodeAt(e - 1))) e--;
  // 外枠のパイプ（行頭のものは直前が空白か行頭なのでエスケープされ得ない）
  if (s < e && line.charCodeAt(s) === 124) s++;
  if (e > s && line.charCodeAt(e - 1) === 124 && !isEscapedPipe(line, e - 1)) e--;

  const cells: string[] = [];
  const spans: CellSpan[] = [];
  let segStart = s;
  const pushSegment = (from: number, to: number): void => {
    let a = from;
    let b = to;
    while (a < b && isSpace(line.charCodeAt(a))) a++;
    while (b > a && isSpace(line.charCodeAt(b - 1))) b--;
    cells.push(unescapeCell(line.slice(a, b)));
    spans.push({ start: a, end: b });
  };
  for (let i = s; i < e; i++) {
    if (line.charCodeAt(i) === 124 && !isEscapedPipe(line, i)) {
      pushSegment(segStart, i);
      segStart = i + 1;
    }
  }
  pushSegment(segStart, e);
  return { cells, spans };
}

/**
 * 区切り行なら列ごとの配置を返す（違えば null）。
 * GFM に合わせ、各セルは `-` の並び（前後に `:` を置ける）で、行に `|` が 1 つ以上要る。
 */
export function isDelimiterRow(line: string): Alignment[] | null {
  if (!hasUnescapedPipe(line)) return null;
  const { cells } = splitRow(line);
  if (cells.length === 0) return null;
  const alignments: Alignment[] = [];
  for (const cell of cells) {
    const m = /^(:?)-+(:?)$/.exec(cell);
    if (m === null) return null;
    const left = m[1] === ':';
    const right = m[2] === ':';
    alignments.push(left && right ? 'center' : left ? 'left' : right ? 'right' : 'none');
  }
  return alignments;
}

/**
 * 表として成立する行の並び（見出し行 + 区切り行 + 本体行）を表（`Table`）へ。
 * 区切り行のセル数が見出し行と違えば表として扱わない（GFM の必須条件）。
 * 本体行の余剰セルは捨て、不足は空文字で埋める（GFM 同様）。
 */
export function parseTableLines(
  lines: string[]
): { table: Table; spans: CellSpan[][] } | null {
  if (lines.length < 2) return null;
  const head = splitRow(lines[0]!);
  if (!hasUnescapedPipe(lines[0]!)) return null;
  const alignments = isDelimiterRow(lines[1]!);
  if (alignments === null) return null;
  if (alignments.length !== head.cells.length) return null;

  const cols = head.cells.length;
  const rows: string[][] = [head.cells];
  const spans: CellSpan[][] = [head.spans];
  for (let i = 2; i < lines.length; i++) {
    const row = splitRow(lines[i]!);
    const cells: string[] = [];
    const sp: CellSpan[] = [];
    const tail = lines[i]!.length;
    for (let c = 0; c < cols; c++) {
      cells.push(row.cells[c] ?? '');
      sp.push(row.spans[c] ?? { start: tail, end: tail });
    }
    rows.push(cells);
    spans.push(sp);
  }
  return { table: Table.create(rows, alignments), spans };
}
