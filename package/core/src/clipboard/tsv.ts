/**
 * Excel 等とのクリップボード往復（TSV・純粋関数）。
 *
 * escapeCell / unescapeCell / splitRow（Markdown の表記）とは独立した 3 つ目のエスケープ層。
 * 書き出し（toTsv）は Excel が受け取れる形に固定し、読み込み（fromTsv）は
 * **Excel の出力だけを厳密に受け、それ以外は素のテキストとして扱う**。
 * `fromTsv(toTsv(rows))` は `<br>` を文字として含む値を除く全ての値で元に戻る（tsv.test.ts が固定）。
 *
 * Word の表は本関数では読まない。Word はセル内の手動改行をプレーンテキストでは素の CRLF で出し、
 * セルを `"` で囲まないため、行区切りと区別できない（実機で確認済み）。host は `html.ts` の
 * `fromHtmlTable`（クリップボードの HTML 形式）を先に試し、`null` のときだけ本関数へ落とす。
 */

/** 引用が要るセル（タブ・改行・二重引用符を含む） */
const NEEDS_QUOTE = /[\t\n"]/;
/**
 * 垂直タブ 0x0B。起案時は「Word の手動改行」と想定したが、実機の Word はクリップボードでは CRLF で出す。
 * Word オブジェクトモデル経由の文字列等に備えた保険として処理は残す。ソースに生の制御文字を書かないため String.fromCharCode で組み立てる（AGENTS.md 規約 3）
 */
const VERTICAL_TAB = new RegExp(String.fromCharCode(11), 'g');
/** セル内の `<br>` 3 表記（parse.ts の unescapeCell と同じ規則） */
const BR_TAG = /<br\s*\/?>/gi;

function quoteField(value: string): string {
  return NEEDS_QUOTE.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/**
 * 2 次元配列を TSV へ。セル区切りはタブ、行区切りは CRLF（Excel が期待する形）。
 * タブ・改行・`"` を含むセルだけ `"` で囲み、内部の `"` を `""` に二重化する。囲みの中の改行は LF。
 * 1 × 1 でも規則は同じ（1 セルの特例は host 側の toSingleCellText）。
 */
export function toTsv(rows: readonly (readonly string[])[]): string {
  return rows.map((row) => row.map(quoteField).join('\t')).join('\r\n');
}

/**
 * 1 セルだけのコピー用。改行を `<br>` に置き換えた素の値（囲みも区切りも付けない）。
 * Markdown の表と同じ表記なので、Excel へ貼っても 1 セルに収まり、メモ帳でも 1 行になり、
 * ted へ貼り戻すと fromTsv が改行へ戻す。
 */
export function toSingleCellText(value: string): string {
  return value.replace(/\n/g, '<br>');
}

/**
 * TSV を 2 次元配列へ。
 * 1. 垂直タブは引用の有無にかかわらずセル内の改行にする（行区切りにはしない）。保険の処理で、実機の Word の手動改行は CRLF で来る（`html.ts` が受ける）
 * 2. 先頭が `"` のフィールドだけ引用扱い。`""` は `"`。閉じる `"` の直後がタブ / 行末 / 終端でなければ
 *    引用扱いをやめて素のテキストにする（先頭以外の `"` は素の文字）
 * 3. 行区切りは引用の外の CRLF / LF / CR。引用の中の CRLF / CR は LF
 * 4. セルの `<br>` `<br/>` `<br />`（大小無視）は改行に戻す（toSingleCellText の逆変換）
 * 5. 末尾の「元テキストが空の行」だけ落とす（Excel が最後に付ける CRLF）。`""` やタブだけの行は空セルの行として残す
 * 6. 列数は最大の行に合わせ、足りない行は空セルで埋める
 * 値の trim と CR の正規化は行わない（Table.pasteBlock の normalizeCellValue が担う）。空のテキストは []。
 */
export function fromTsv(text: string): string[][] {
  const src = text;
  const n = src.length;
  const rows: string[][] = [];
  /** 各行の元テキストが空だったか（末尾の空行の判定に使う。`""` は空セルであって空行ではない） */
  const emptyRow: boolean[] = [];
  let row: string[] = [];
  let rowStart = 0;
  let i = 0;

  /** 引用なしのフィールド（次のタブ / 行区切りまで） */
  const readRaw = (): string => {
    let j = i;
    while (j < n && src[j] !== '\t' && src[j] !== '\n' && src[j] !== '\r') j++;
    const value = src.slice(i, j);
    i = j;
    return value;
  };

  /** 引用つきのフィールド。閉じられなければ null（呼び出し側が素のテキストとして読み直す） */
  const readQuoted = (): string | null => {
    let j = i + 1;
    let buf = '';
    while (j < n) {
      const ch = src[j]!;
      if (ch === '"') {
        if (src[j + 1] === '"') {
          buf += '"';
          j += 2;
          continue;
        }
        const next = src[j + 1];
        if (next === undefined || next === '\t' || next === '\n' || next === '\r') {
          i = j + 1;
          return buf;
        }
        return null;
      }
      if (ch === '\r') {
        buf += '\n';
        j += src[j + 1] === '\n' ? 2 : 1;
        continue;
      }
      buf += ch;
      j += 1;
    }
    return null;
  };

  while (i <= n) {
    let value: string;
    if (src[i] === '"') {
      const quoted = readQuoted();
      value = quoted === null ? readRaw() : quoted;
    } else {
      value = readRaw();
    }
    row.push(value);
    if (i >= n) {
      rows.push(row);
      emptyRow.push(rowStart === n);
      break;
    }
    const ch = src[i]!;
    if (ch === '\t') {
      i += 1;
      continue;
    }
    const rowEnd = i;
    i += ch === '\r' && src[i + 1] === '\n' ? 2 : 1;
    rows.push(row);
    emptyRow.push(rowEnd === rowStart);
    row = [];
    rowStart = i;
    if (i >= n) break;
  }

  while (rows.length > 0 && emptyRow[rows.length - 1] === true) {
    rows.pop();
    emptyRow.pop();
  }
  const cols = rows.reduce((max, r) => Math.max(max, r.length), 0);
  return rows.map((r) => {
    const out = r.map((v) => v.replace(VERTICAL_TAB, '\n').replace(BR_TAG, '\n'));
    while (out.length < cols) out.push('');
    return out;
  });
}
