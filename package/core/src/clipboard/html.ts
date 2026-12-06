/**
 * クリップボードの HTML 形式（CF_HTML の `<table>`）を 2 次元配列へ（純粋関数）。
 *
 * Word はセル内の手動改行（Shift+Enter）をプレーンテキストでは素の CRLF で出し、セルを `"` で囲まないため、
 * `fromTsv` では「セル内改行」と「行区切り」を区別できない（実機で確認済み）。
 * HTML 形式ならセル内改行は `<br>`、行区切りは `<tr>` として構造的に区別できる（Excel も同じ経路で HTML を出す）。
 * host は本関数を先に試し、`null` なら `fromTsv` へ落とす。
 *
 * `tsv.ts` とは独立（import しない）。HTML 経路では文字の `<br>`（`&lt;br&gt;` で来る）は文字のまま残す。
 * DOM API・Node API は使わない（AGENTS.md 規約 1・iofree.test.ts）。正規表現は非貪欲 + 文字クラスのみ（線形）。
 */

/** `colspan` / `rowspan` の上限。異常値で格子が膨れないための安全弁（貼り付け後の上限は pasteBlock 側） */
const MAX_SPAN = 1000;

interface OpenTag {
  attrs: string;
  /** タグ開始位置 */
  start: number;
  /** `>` の直後 */
  end: number;
}

/** 大小無視で `<name ...>` の開始タグを列挙する（閉じタグ `</name>` は含まない） */
function openTags(src: string, name: string): OpenTag[] {
  const re = new RegExp(`<${name}(\\s[^>]*)?>`, 'gi');
  const out: OpenTag[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) {
    out.push({ attrs: m[1] ?? '', start: m.index, end: m.index + m[0].length });
  }
  return out;
}

/** `colspan=2` / `rowspan="3"` 等の値。無い・1 以下・数でないときは 1 */
function spanOf(attrs: string, name: 'colspan' | 'rowspan'): number {
  const m = new RegExp(`\\b${name}\\s*=\\s*["']?(\\d+)`, 'i').exec(attrs);
  if (m === null) return 1;
  const n = Number(m[1]);
  if (!Number.isFinite(n) || n < 2) return 1;
  return Math.min(n, MAX_SPAN);
}

/** 数値参照 `&#NN;` / `&#xHH;` の復号。範囲外・サロゲート・NUL は素のまま返す */
function decodeNumeric(body: string, raw: string): string {
  const hex = body[0] === 'x' || body[0] === 'X';
  const code = Number.parseInt(hex ? body.slice(1) : body, hex ? 16 : 10);
  if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return raw;
  return String.fromCodePoint(code);
}

const NAMED: Record<string, string> = {
  nbsp: ' ',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

/**
 * エンティティの復号。`&amp;` は最後に戻す（`&amp;lt;` が `&lt;` の文字列のまま残るように）。
 * `&nbsp;` は半角空白（U+00A0 にしない。見えない文字を表へ入れない）。
 */
function decodeEntities(s: string): string {
  return s
    .replace(/&(#[0-9]+|#[xX][0-9a-fA-F]+|nbsp|lt|gt|quot|apos);/g, (raw, body: string) => {
      if (body[0] === '#') return decodeNumeric(body.slice(1), raw);
      return NAMED[body.toLowerCase()] ?? raw;
    })
    .replace(/&amp;/g, '&');
}

/**
 * cell の中身（開始タグの直後から閉じタグの直前まで）を値へ。順序は固定:
 * 1. HTML の空白（空白・タブ・CR・LF・FF）の連続を半角空白 1 個に畳む（整形用の改行とインデントが消える）
 * 2. `<br>` 3 表記と `</p>` を改行に
 * 3. 残りのタグを除く
 * 4. エンティティを復号する（復号後は再解釈しない）
 * 5. 行ごとに trim し、先頭と末尾の空行を落とす
 */
function cellValue(inner: string): string {
  const collapsed = inner.replace(/[ \t\r\n\f]+/g, ' ');
  const withBreaks = collapsed.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p\s*>/gi, '\n');
  const noTags = withBreaks.replace(/<[^>]*>/g, '');
  const lines = decodeEntities(noTags)
    .split('\n')
    .map((line) => line.trim());
  while (lines.length > 0 && lines[0] === '') lines.shift();
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return lines.join('\n');
}

interface Cell {
  value: string;
  colspan: number;
  rowspan: number;
}

/** 1 つの `<tr>` の中身から cell を列挙する。閉じタグ `</td>` の省略にも耐える（次の cell の開始か行末まで） */
function cellsOf(rowInner: string): Cell[] {
  const tags = openTags(rowInner, 't[dh]');
  return tags.map((tag, i) => {
    const next = tags[i + 1];
    const raw = rowInner.slice(tag.end, next === undefined ? rowInner.length : next.start);
    const inner = raw.replace(/<\/t[dh]\s*>[\s\S]*$/i, '');
    return { value: cellValue(inner), colspan: spanOf(tag.attrs, 'colspan'), rowspan: spanOf(tag.attrs, 'rowspan') };
  });
}

/**
 * HTML 形式のクリップボード文字列から最初の `<table>` を読み、2 次元配列にする。
 * 読めないときは `null`（呼び出し側が `fromTsv` へ落とす）:
 * `<table>` が無い（VS Code のエディタからのコピー等）・`</table>` が無い・`<table>` がネストしている・行や cell が 1 つも無い。
 *
 * - CF_HTML ヘッダ（`Version:` / `StartHTML:` 行）が残っていても、`<!--StartFragment-->` が `<table>` の内側（Excel）でも同じ結果
 * - `<th>` は `<td>` と同じ本体行。`<caption>` は中身ごと捨てる。`<thead>` `<tbody>` `<col>` 等は行の外側なので影響しない
 * - `colspan` / `rowspan` は占有格子で展開する（左上に値・残りは空セル。Excel の TSV と同じ形）
 * - 列数は最大の行に合わせ、足りない行は空セルで埋める。空セルだけの行も落とさない（Word の「本当に空の行」を保つ）
 * - 書式・数式・画像は落ちる。値の CRLF → LF・両端 trim は `Table.pasteBlock` の `normalizeCellValue` が担う
 */
export function fromHtmlTable(html: string): string[][] | null {
  const cleaned = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style)(\s[^>]*)?>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<caption(\s[^>]*)?>[\s\S]*?<\/caption\s*>/gi, '');

  const open = /<table(\s[^>]*)?>/i.exec(cleaned);
  if (open === null) return null;
  const bodyStart = open.index + open[0].length;
  const close = /<\/table\s*>/i.exec(cleaned.slice(bodyStart));
  if (close === null) return null;
  const inner = cleaned.slice(bodyStart, bodyStart + close.index);
  if (/<table(\s[^>]*)?>/i.test(inner)) return null;

  const trs = openTags(inner, 'tr');
  if (trs.length === 0) return null;
  const rowsCells: Cell[][] = trs.map((tr, i) => {
    const next = trs[i + 1];
    const raw = inner.slice(tr.end, next === undefined ? inner.length : next.start);
    return cellsOf(raw.replace(/<\/tr\s*>[\s\S]*$/i, ''));
  });
  if (rowsCells.every((cells) => cells.length === 0)) return null;

  // 占有格子への配置（rowspan / colspan の展開）
  const rowCount = rowsCells.length;
  const grid: (string | undefined)[][] = rowsCells.map(() => []);
  const occupied = new Set<string>();
  rowsCells.forEach((cells, r) => {
    const row = grid[r]!;
    let c = 0;
    for (const cell of cells) {
      while (occupied.has(`${r},${c}`)) c += 1;
      row[c] = cell.value;
      for (let dr = 0; dr < cell.rowspan; dr += 1) {
        const rr = r + dr;
        if (rr >= rowCount) break;
        for (let dc = 0; dc < cell.colspan; dc += 1) {
          if (dr === 0 && dc === 0) continue;
          occupied.add(`${rr},${c + dc}`);
          grid[rr]![c + dc] = '';
        }
      }
      c += cell.colspan;
    }
  });

  const cols = grid.reduce((max, row) => Math.max(max, row.length), 0);
  return grid.map((row) => {
    const out: string[] = [];
    for (let c = 0; c < cols; c += 1) out.push(row[c] ?? '');
    return out;
  });
}
