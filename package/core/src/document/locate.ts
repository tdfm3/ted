/**
 * Markdown 文書からの GFM 表の特定（純粋関数）。
 *
 * fence（``` / ~~~）の中は対象外にする。fence の走査規則は CommonMark に合わせる。
 *
 * 返すオフセットは UTF-16 コード単位で、VS Code の positionAt と同じ座標系（改行は文書のまま）。
 */

import { hasUnescapedPipe, isDelimiterRow, parseTableLines, splitRow, type CellSpan } from '../markdown/parse';
import type { CellPosition } from '../table/cellPosition';
import type { Table } from '../table/table';

/** 文書の 1 行（行テキストに改行は含めない） */
export interface DocLine {
  text: string;
  /** 行頭オフセット */
  start: number;
  /** 次の行頭オフセット（最終行は文書末尾） */
  next: number;
}

/** 文書を行に分ける（CRLF / LF のどちらでも） */
export function splitLines(text: string): DocLine[] {
  const out: DocLine[] = [];
  let pos = 0;
  while (pos < text.length) {
    const nl = text.indexOf('\n', pos);
    if (nl === -1) {
      out.push({ text: text.slice(pos), start: pos, next: text.length });
      break;
    }
    const end = nl > pos && text.charCodeAt(nl - 1) === 13 ? nl - 1 : nl;
    out.push({ text: text.slice(pos, end), start: pos, next: nl + 1 });
    pos = nl + 1;
  }
  return out;
}

/** 開始 fence: 行頭 0〜3 空白 + 3 個以上の ` または ~ + info string */
const FENCE_OPEN = /^( {0,3})(`{3,}|~{3,})(.*)$/;

/**
 * 文書中の fence が占める行に true を立てた配列（開始行・閉じ行も含む）。
 * 閉じ fence は開始と同じ文字を同数以上（行頭 0〜3 空白・後続は空白のみ）。無ければ文書末尾まで。
 */
export function fenceLineMask(lines: DocLine[]): boolean[] {
  const mask = new Array<boolean>(lines.length).fill(false);
  let i = 0;
  while (i < lines.length) {
    const open = FENCE_OPEN.exec(lines[i]!.text);
    if (open === null) {
      i++;
      continue;
    }
    const marker = open[2]!;
    const info = open[3] ?? '';
    if (marker.startsWith('`') && info.includes('`')) {
      // バッククォート fence の info string にバッククォートは書けない（CommonMark）
      i++;
      continue;
    }
    const closeRe = new RegExp(`^ {0,3}${marker.startsWith('`') ? '`' : '~'}{${marker.length},}[ \\t]*$`);
    let close = -1;
    for (let j = i + 1; j < lines.length; j++) {
      if (closeRe.test(lines[j]!.text)) {
        close = j;
        break;
      }
    }
    const last = close === -1 ? lines.length - 1 : close;
    for (let j = i; j <= last; j++) mask[j] = true;
    i = last + 1;
  }
  return mask;
}

/**
 * 表の行にできないブロック（引用・リスト・見出し・水平線）の始まり。
 * 引用 / リスト内の字下げ表は Phase 1 の対象外（書き戻しでインデント維持が要るため）。
 */
const BLOCK_PREFIX = /^ {0,3}(?:>|[-*+][ \t]|\d{1,9}[.)][ \t]|#{1,6}(?:[ \t]|$)|(?:[-*_][ \t]*){3,}$)/;
/** 行頭の空白が 4 個以上ならコードブロック（表にしない） */
const INDENTED_CODE = /^(?: {4}|\t)/;
/**
 * 字下げされた見出し行は表の始まりにしない。
 * GFM は 3 個までの字下げを許すが、リスト項目の中の表もこの形になる（`- 手順` の次の行を 2 個字下げ）。
 * 本ツールは正準形（字下げなし）で書き戻すため、字下げを保てずリストから飛び出してしまう。
 * 引用 / リスト内の表は Phase 1 の対象外（将来拡張）なので、字下げの有無で機械的に切り分ける。
 */
const INDENTED_HEAD = /^[ \t]/;

function isCandidateLine(text: string): boolean {
  if (text.trim() === '') return false;
  if (INDENTED_CODE.test(text)) return false;
  if (BLOCK_PREFIX.test(text)) return false;
  if (FENCE_OPEN.test(text)) return false;
  return true;
}

/** 文書中の 1 つの表 */
export interface TableLocation {
  /** 見出し行（0 始まり） */
  readonly startLine: number;
  /** 最終行（本体が無ければ区切り行） */
  readonly endLine: number;
  /** 見出し行の行頭オフセット */
  readonly start: number;
  /** 最終行の行末オフセット（改行を含まない） */
  readonly end: number;
  /** text.slice(start, end) と同一 */
  readonly raw: string;
  /** 内容 */
  readonly table: Table;
  /** 各セルの行内スパン（table.rows と同じ形。問題パネルの Range に使う） */
  readonly spans: readonly (readonly CellSpan[])[];
}

/**
 * 表のセルが、文書の中のどの行と桁にあるか（問題パネルで指摘のセルを指すのに使う）。
 * 見出し行は表の先頭行、2 行目以降は区切り行を飛ばして数える。
 * 表の外のセルと、位置の無いセルは null。幅 0 のセルは、1 文字分の幅にする（end = start + 1）。
 */
export function cellRangeAt(
  location: TableLocation,
  cell: CellPosition
): { line: number; start: number; end: number } | null {
  if (cell.row >= location.table.rowCount || cell.column >= location.table.columnCount) return null;
  const line = cell.row === 0 ? location.startLine : location.startLine + cell.row + 1;
  const span = location.spans[cell.row]?.[cell.column];
  if (line > location.endLine || span === undefined) return null;
  return { line, start: span.start, end: Math.max(span.end, span.start + 1) };
}

/**
 * 文書中の GFM 表を文書順に返す。
 * 表の開始条件: 候補行（fence 外・字下げなし・引用 / リスト / 見出し / 水平線でない）で
 * エスケープされていない `|` を持ち、次の行が同じセル数の区切り行であること。
 * 本体行は「候補行 かつ エスケープされていない `|` を持つ行」が続く間。
 */
export function locateTables(text: string): TableLocation[] {
  const lines = splitLines(text);
  const inFence = fenceLineMask(lines);
  const out: TableLocation[] = [];
  let i = 0;
  while (i + 1 < lines.length) {
    const head = lines[i]!;
    if (
      inFence[i] === true ||
      inFence[i + 1] === true ||
      INDENTED_HEAD.test(head.text) ||
      !isCandidateLine(head.text) ||
      !hasUnescapedPipe(head.text)
    ) {
      i++;
      continue;
    }
    const alignments = isDelimiterRow(lines[i + 1]!.text);
    if (alignments === null || alignments.length !== splitRow(head.text).cells.length) {
      i++;
      continue;
    }
    let last = i + 1;
    for (let j = i + 2; j < lines.length; j++) {
      if (inFence[j] === true) break;
      const body = lines[j]!.text;
      if (!isCandidateLine(body) || !hasUnescapedPipe(body)) break;
      last = j;
    }
    const parsed = parseTableLines(lines.slice(i, last + 1).map((l) => l.text));
    if (parsed !== null) {
      const start = head.start;
      const end = lines[last]!.start + lines[last]!.text.length;
      out.push({
        startLine: i,
        endLine: last,
        start,
        end,
        raw: text.slice(start, end),
        table: parsed.table,
        spans: parsed.spans,
      });
    }
    i = last + 1;
  }
  return out;
}

/** 引用（`>`）やリストの印を落として、表の行としての形だけを見る */
function stripBlockPrefix(text: string): string {
  return text.replace(/^ {0,3}(?:> ?)+/, '').replace(/^ {0,3}(?:[-*+]|\d{1,9}[.)])[ \t]+/, '');
}

/**
 * その行が「表に見えるのに Phase 1 では扱えない表」の一部か。
 * コードブロック・引用・リストの中の表の上で `ted.editTable` を実行したときに、
 * 見えている表を無視して空の新規表を差し込んでしまうのを防ぐために使う。
 */
export function looksLikeUnsupportedTable(text: string, line: number): boolean {
  if (findTableAtLine(text, line) !== null) return false;
  const lines = splitLines(text);
  const here = lines[line];
  if (here === undefined || !hasUnescapedPipe(stripBlockPrefix(here.text))) return false;
  // 空行に挟まれたひとかたまりの中に区切り行があれば「表に見える」とみなす
  let from = line;
  while (from > 0 && lines[from - 1]!.text.trim() !== '') from--;
  let to = line;
  while (to + 1 < lines.length && lines[to + 1]!.text.trim() !== '') to++;
  for (let j = from; j <= to; j++) {
    if (isDelimiterRow(stripBlockPrefix(lines[j]!.text)) !== null) return true;
  }
  return false;
}

/**
 * 表の番号。文書の中の表を先頭から数えた番号（1 始まり）で、ビューの題名に使う。
 * その行から始まる表が無ければ 0（まだ文書に無い新しい表と同じ扱い）。
 */
export function tableNumber(text: string, startLine: number): number {
  return locateTables(text).findIndex((t) => t.startLine === startLine) + 1;
}

/** その行を含む表（見出し行から最終行まで）。無ければ null */
export function findTableAtLine(text: string, line: number): TableLocation | null {
  for (const t of locateTables(text)) {
    if (line >= t.startLine && line <= t.endLine) return t;
  }
  return null;
}
