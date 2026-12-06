import { columnLabel, type Alignment, type CellPosition, type Table, type TableIssue } from '@ted/core';
import { HIT_PX } from '../webview/colwidth';
import { issueText } from './messages';
import { DEFAULT_FONT_FAMILY, DEFAULT_FONT_SIZE } from './settings';

/**
 * Webview HTML の組み立て（純粋部・vitest 対象）。
 * vscode モジュールへは依存しない。VS Code API との配線は infrastructure/vscodeViewAdapter.ts の責務。
 *
 * 外殻（buildShellHtml）はパネル生成時 1 回だけ webview.html へ設定し、以後の表示更新は
 * 格子（buildGridHtml）の断片を {type:'update'} で送って #ted-root を差し替える。
 * 下部バー（書き戻しのボタン）は #ted-root の外に置くため、更新で消えない。
 * 列幅（<style id="ted-colwidth">）と CSS 変数（--ted-font-family / --ted-font-size / --ted-zoom）も
 * #ted-root の外で、Webview が見た目だけの状態として書き換える（AGENTS.md 規約 21）。
 */

function esc(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** 属性値へ入れる（改行は数値参照。data-v からセルの生の値を取り出すため） */
function escAttr(text: string): string {
  return esc(text).replace(/\n/g, '&#10;');
}

/**
 * VS Code の Webview コンテキストメニュー（contributes.menus の webview/context）用の data 属性。
 * JSON は文書のルートからクリックした要素まで内側優先でマージされ、when 句の context key になる。
 * 区分（webviewSection）は table = cell / thead = column / th.row = row / 入力欄 = input。td には付けない（HTML の肥大を避ける）。
 * body の preventDefaultContextMenuItems で既定項目（コピー等）を隠し、入力欄だけ false で既定項目を戻す
 */
export function contextAttr(context: Readonly<Record<string, string | boolean>>): string {
  return `data-vscode-context="${esc(JSON.stringify(context))}"`;
}

/** 格子の要素ごとのコンテキスト（唯一の正。manifest.test.ts が package.json の when 句と突合する） */
export const GRID_CONTEXT = {
  body: { preventDefaultContextMenuItems: true },
  table: { webviewSection: 'cell' },
  thead: { webviewSection: 'column' },
  row: { webviewSection: 'row' },
  input: { webviewSection: 'input', preventDefaultContextMenuItems: false },
} as const;

/** Webview に適用する CSP。スクリプトは nonce 付き inline のみ・外部リソース全面禁止 */
export function buildCsp(nonce: string): string {
  return `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';`;
}

/** 格子の上の印の色。GRID_CSS と SHELL_CSS が同じ値を読む唯一の正 */
export const VIEW_COLORS = {
  /** 現在セルの青枠（outline 2px）とセル編集中の入力欄の枠 */
  cursor: '#0b5cad',
  /** Ctrl+M の列範囲の淡青 */
  range: '#dbe9f8',
  /** 見出し行（1 行目）の地 */
  headerFill: '#f2f2f2',
  /** 行 / 列ラベルの地 */
  labelFill: '#e8e8e8',
  /** エラーのセルの枠 */
  error: '#b00020',
  /** エラーのセルの地 */
  errorFill: '#fde7e9',
  /** 警告のセルの枠 */
  warn: '#b26a00',
  /** 警告のセルの地 */
  warnFill: '#fff4e0',
  /** セル編集中の入力欄の地。選択中の青枠と見分けられるようにする */
  editFill: '#fffdf0',
} as const;

/**
 * 行ラベル（行番号）の列幅。桁数で伸び縮みさせず固定する。
 * 横スクロールを列の切れ目で止める位置（scroll-padding-left）がこの幅に依るため、
 * 幅が内容次第で変わると止まる位置がずれる。4 桁（1000 行）まで入る。
 */
const LABEL_WIDTH_PX = 40;
/**
 * 列ラベル（A, B, C…）の行の高さ。行ラベルの幅と同じ理由で固定する。
 * 縦スクロールを行の切れ目で止める位置（scroll-padding-top）がこの高さに依る。
 */
const HEADER_HEIGHT_PX = 24;
/**
 * スクロールで行 / 列が止まる位置＝行ラベルの右端 / 列ラベルの下端。
 * scroll-padding は scroll-snap と scrollIntoView の双方に効くので、
 * カーソル移動で端のセルがラベルの下へ潜ることも防げる。
 */
const LABEL_SCROLL_PAD = `${LABEL_WIDTH_PX}px`;
const HEADER_SCROLL_PAD = `${HEADER_HEIGHT_PX}px`;
/** 下部バーの高さ（border-top を除く）と、格子の下に予約する高さ */
const BAR_HEIGHT_PX = 30;
const BAR_RESERVE = `${BAR_HEIGHT_PX + 1 + 4}px`;

/**
 * 格子（表本体）の見た目。印刷体裁ではなく編集用の白地固定。
 * 行 / 列ラベルは sticky で、横長の表でもスクロール中に見える。
 *
 * セルの地の色は **指摘（error / warn）> Ctrl+M の列範囲 > 見出し行 > 既定（白）** の順で決まる。
 * `td` には既定の地（白）が付いているため、範囲や指摘の class だけでは詳細度が足りず色が乗らない。
 * そこで 範囲 / error / warn の 3 つを `table.ted-grid tr td.<class>`（見出し行の `tr.ted-header td` と同じ詳細度）へ揃え、
 * **この並び順**で優先順を決めている。1 つだけ `tr` を外すと詳細度が下がって並び順と食い違い、
 * 範囲を選んだ瞬間に指摘の赤 / 橙が淡青へ塗り替わる。色を増やすときも同じ形にすること（`view.test.ts` が出現順を固定する）。
 *
 * 文字の大きさが変わるのはセル（td）と入力欄だけ（`calc(var(--ted-font-size) * var(--ted-zoom))`）。
 * 行 / 列ラベル（11px）・列ラベルの高さ 24px・行ラベルの幅 40px は変えない（scroll-padding と sticky の不変条件・規約 23）。
 * 列ラベルは `white-space: nowrap`（折り返して 24px を超えないように）で、右端 HIT_PX の `::after` が列幅ドラッグの当たり判定。
 * 手動の列幅は外殻の `<style id="ted-colwidth">` が th.col / td に border-box の width を上書きする（colwidth.ts）。
 */
const GRID_CSS = `
body { margin: 0 16px 16px 0; background: #fff; color: #222; font-family: var(--ted-font-family); font-size: 13px; }
table.ted-grid { border-collapse: collapse; table-layout: fixed; }
table.ted-grid th, table.ted-grid td { border: 1px solid #999; padding: 2px 6px; vertical-align: top; text-align: left; }
table.ted-grid td { min-width: 6em; max-width: 24em; white-space: pre-wrap; overflow-wrap: anywhere; background: #fff; }
table.ted-grid td { font-size: calc(var(--ted-font-size) * var(--ted-zoom)); }
table.ted-grid th.col, table.ted-grid th.row, table.ted-grid th.corner { background: ${VIEW_COLORS.labelFill}; color: #555; font-weight: normal; text-align: center; font-size: 11px; }
table.ted-grid th.col, table.ted-grid th.corner { position: sticky; top: 0; z-index: 3; box-sizing: border-box; height: ${HEADER_HEIGHT_PX}px; }
table.ted-grid th.row, table.ted-grid th.corner { position: sticky; left: 0; z-index: 2; box-sizing: border-box; width: ${LABEL_WIDTH_PX}px; min-width: ${LABEL_WIDTH_PX}px; max-width: ${LABEL_WIDTH_PX}px; padding: 2px 2px; }
table.ted-grid th.col { white-space: nowrap; }
table.ted-grid th.col::after { content: ''; position: absolute; top: 0; bottom: 0; right: 0; width: ${HIT_PX}px; cursor: col-resize; }
html.ted-resizing, html.ted-resizing * { cursor: col-resize; user-select: none; }
table.ted-grid tbody td { scroll-snap-align: start; }
table.ted-grid th.corner { z-index: 4; }
table.ted-grid tr.ted-header td { font-weight: bold; background: ${VIEW_COLORS.headerFill}; }
table.ted-grid tr td.ted-range, table.ted-grid tr th.col.ted-range { background: ${VIEW_COLORS.range}; }
table.ted-grid td.al-center { text-align: center; }
table.ted-grid td.al-right { text-align: right; }
table.ted-grid tr td.ted-error { background: ${VIEW_COLORS.errorFill}; box-shadow: inset 0 0 0 1px ${VIEW_COLORS.error}; }
table.ted-grid tr td.ted-warn { background: ${VIEW_COLORS.warnFill}; box-shadow: inset 0 0 0 1px ${VIEW_COLORS.warn}; }
table.ted-grid td.ted-cursor { outline: 2px solid ${VIEW_COLORS.cursor}; outline-offset: -2px; }
`;

/**
 * 外殻（格子の置き場・入力欄・下部バー・トースト）。
 * 下部バーは固定配置。格子は window スクロールのままにし、body の padding と
 * html の scroll-padding で最終行・先頭列が隠れないようにする。
 * body の padding-left は 0 を明示する（VS Code は Webview の body に既定で左右 20px の padding を付けるため、
 * 書かないと格子の左に隙間ができ、行ラベルの sticky とスクロールの止まる位置もずれる）。
 */
const SHELL_CSS = `
body { padding-left: 0; padding-bottom: ${BAR_RESERVE}; }
html { scroll-padding-left: ${LABEL_SCROLL_PAD}; scroll-padding-top: ${HEADER_SCROLL_PAD}; scroll-padding-bottom: ${BAR_RESERVE}; scroll-snap-type: both mandatory; }
#ted-stage { position: relative; display: inline-block; }
#ted-input { position: absolute; left: 0; top: 0; box-sizing: border-box; margin: 0; padding: 2px 6px; border: 3px solid ${VIEW_COLORS.cursor}; outline: none; resize: none; overflow: hidden; background: ${VIEW_COLORS.editFill}; box-shadow: 0 1px 6px rgba(11, 92, 173, 0.35); color: #222; font-family: inherit; font-size: calc(var(--ted-font-size) * var(--ted-zoom)); line-height: inherit; white-space: pre-wrap; overflow-wrap: anywhere; z-index: 5; }
#ted-measure { position: absolute; left: -99999px; top: 0; visibility: hidden; white-space: pre; font-family: inherit; font-size: calc(var(--ted-font-size) * var(--ted-zoom)); pointer-events: none; }
#ted-input.hidden { opacity: 0; width: 1px; height: 1px; padding: 0; border: none; pointer-events: none; z-index: -1; }
#ted-bar { position: fixed; left: 0; right: 0; bottom: 0; z-index: 10; display: flex; align-items: center; gap: 10px; height: ${BAR_HEIGHT_PX}px; padding: 0 8px; border-top: 1px solid #ccc; background: #f7f7f7; font-size: 12px; white-space: nowrap; }
#ted-bar button { font-size: 12px; padding: 2px 10px; }
#ted-toast { position: fixed; left: 50%; bottom: ${BAR_HEIGHT_PX + 14}px; transform: translateX(-50%); background: #333; color: #fff; padding: 6px 12px; border-radius: 4px; font-size: 12px; opacity: 0; transition: opacity 0.2s; pointer-events: none; z-index: 20; }
#ted-toast.show { opacity: 0.95; }
`;

const ALIGN_CLASS: Record<string, string> = {
  none: '',
  left: '',
  center: ' al-center',
  right: ' al-right',
};

/**
 * 列ラベルに出す配置の印（Markdown の区切り行と同じ書き方。既定は印なし）。
 * 配置は none と left が格子上でまったく同じに見えるため、印が無いと F2〜F4 の意味が伝わらない。
 * 印と表示名の正はここ（VIEW_COLORS と同じ扱い。view.test.ts が参照する）。
 */
export const ALIGN_MARK: Readonly<Record<Alignment, string>> = {
  none: '',
  left: ':-',
  center: ':-:',
  right: '-:',
};

/** 配置の表示名（列ラベルの data 属性と title で使う） */
export const ALIGN_LABEL: Readonly<Record<Alignment, string>> = {
  none: '既定',
  left: '左寄せ',
  center: '中央',
  right: '右寄せ',
};

/** 配置キーの案内（列ラベルの title） */
export const ALIGN_KEY_HINT = 'F2 左寄せ / F3 中央 / F4 右寄せ・もう一度押すと既定';

/** セル位置 → 最も重い指摘（error 優先）。強調表示と title に使う */
function issueMap(issues: readonly TableIssue[]): Map<string, TableIssue> {
  const map = new Map<string, TableIssue>();
  for (const issue of issues) {
    for (const cell of issue.cells) {
      const key = `${cell.row},${cell.column}`;
      const prev = map.get(key);
      if (prev === undefined || (prev.severity !== 'error' && issue.severity === 'error')) {
        map.set(key, issue);
      }
    }
  }
  return map;
}

/**
 * 格子の HTML（#ted-root の中身）。
 * 列ラベルは A, B, C…、行ラベルは 1, 2, 3… で、1 行目が GFM の見出し行。
 * 列ラベルには配置の印（`A :-:`）と data 属性（label / align / align-label）を付ける。
 * highlight が真のときだけ指摘のあるセルへ色と title を付ける（書き戻しを試みた後）。
 * カーソルの class は Webview 側が付ける（更新のたびに焼き込まない）。
 * 右クリックメニューの区分（data-vscode-context）は table / thead / th.row に置く。th.col と td の文字列は変えない
 * （つまみ要素も td の属性も足さない）。
 */
export function buildGridHtml(
  table: Table,
  issues: readonly TableIssue[] = [],
  highlight = false
): string {
  const cols = table.columnCount;
  const rows = table.rowCount;
  const marks = highlight ? issueMap(issues) : new Map<string, TableIssue>();
  const out: string[] = [`<table class="ted-grid" ${contextAttr(GRID_CONTEXT.table)}>`];
  out.push(`<thead ${contextAttr(GRID_CONTEXT.thead)}><tr><th class="corner"></th>`);
  for (let c = 0; c < cols; c++) {
    const align: Alignment = table.alignments[c] ?? 'none';
    const label = columnLabel(c);
    const mark = ALIGN_MARK[align];
    const title = esc(`配置: ${ALIGN_LABEL[align]}（${ALIGN_KEY_HINT}）`);
    out.push(
      `<th class="col" data-c="${c}" data-label="${esc(label)}" data-align="${align}" data-align-label="${ALIGN_LABEL[align]}" title="${title}">${esc(label)}${mark === '' ? '' : ` ${esc(mark)}`}</th>`
    );
  }
  out.push('</tr></thead><tbody>');
  for (let r = 0; r < rows; r++) {
    out.push(`<tr${r === 0 ? ' class="ted-header"' : ''}><th class="row" data-r="${r}" ${contextAttr(GRID_CONTEXT.row)}>${r + 1}</th>`);
    for (let c = 0; c < cols; c++) {
      const value = table.rows[r]?.[c] ?? '';
      const align = ALIGN_CLASS[table.alignments[c] ?? 'none'] ?? '';
      const issue = marks.get(`${r},${c}`);
      const state = issue === undefined ? '' : issue.severity === 'error' ? ' ted-error' : ' ted-warn';
      const title = issue === undefined ? '' : ` title="${esc(`${issue.rule} ${issueText(issue)}`)}"`;
      const body = esc(value).replace(/\n/g, '<br>');
      out.push(
        `<td data-r="${r}" data-c="${c}" data-v="${escAttr(value)}" class="cell${align}${state}"${title}>${body}</td>`
      );
    }
    out.push('</tr>');
  }
  out.push('</tbody></table>');
  return out.join('');
}

/** ビューの題名。新しい表（表の番号 0）は「新しい表」、既存の表は「表 N」 */
export function viewTitle(documentName: string, tableNumber: number): string {
  return tableNumber === 0 ? `ted: ${documentName} 新しい表` : `ted: ${documentName} 表 ${tableNumber}`;
}

export interface ShellOptions {
  title: string;
  bodyHtml: string;
  nonce: string;
  /** webview クライアント（dist/webview.js の中身）。nonce 付き inline で埋め込む */
  script: string;
  /** 拡張の版。<html> の data 属性に置き、Webview が起動時にコンソールへ出す（動いている版の確認用） */
  version?: string;
  /** 設定 ted.fontFamily（settings.ts で検査済み）。省略時は既定 */
  fontFamily?: string;
  /** 設定 ted.fontSize（px・検査済み）。省略時は既定 */
  fontSize?: number;
}

/**
 * `<html>` の inline style（CSS 変数）。設定値は `<style>` の文字列へ連結せず属性へ置く（esc 済み）。
 * Webview は設定変更（style メッセージ）と拡大 / 縮小で style.setProperty により同じ変数を書き換える
 */
export function rootStyleAttr(fontFamily: string, fontSize: number): string {
  return `style="--ted-font-family: ${esc(fontFamily)}; --ted-font-size: ${fontSize}px; --ted-zoom: 1;"`;
}

/** Webview の外殻 HTML（パネル生成時に 1 回だけ webview.html へ設定する） */
export function buildShellHtml(opts: ShellOptions): string {
  const lines: string[] = [];
  lines.push('<!DOCTYPE html>');
  const version = opts.version === undefined ? '' : ` data-ted-version="${esc(opts.version)}"`;
  const rootStyle = rootStyleAttr(opts.fontFamily ?? DEFAULT_FONT_FAMILY, opts.fontSize ?? DEFAULT_FONT_SIZE);
  lines.push(`<html lang="ja"${version} ${rootStyle}>`);
  lines.push('<head>');
  lines.push('<meta charset="utf-8">');
  lines.push(`<meta http-equiv="Content-Security-Policy" content="${buildCsp(opts.nonce)}">`);
  lines.push(`<title>${esc(opts.title)}</title>`);
  lines.push(`<style>${GRID_CSS}${SHELL_CSS}</style>`);
  // 手動の列幅（Webview が中身を書き換える。#ted-root の外なので update で消えない）
  lines.push('<style id="ted-colwidth"></style>');
  lines.push('</head>');
  lines.push(`<body ${contextAttr(GRID_CONTEXT.body)}>`);
  lines.push('<div id="ted-stage">');
  lines.push(`<div id="ted-root">${opts.bodyHtml}</div>`);
  lines.push(
    // 選択中も書き込み可のままにする。readonly にすると日本語入力の 1 文字目に IME が付かず
    // 素の英字が入ってしまうため（readonly は試したうえで戻した）
    `<textarea id="ted-input" class="hidden" rows="1" autocomplete="off" autocapitalize="off" spellcheck="false" ${contextAttr(GRID_CONTEXT.input)}></textarea>`
  );
  // 列幅を内容に合わせるときの計測要素（不可視）
  lines.push('<span id="ted-measure"></span>');
  lines.push('</div>');
  lines.push('<div id="ted-bar">');
  lines.push(
    '<button type="button" id="ted-save-close" title="Ctrl+Shift+S。フォーマットチェックの後、元の表の場所へ書き戻してビューを閉じる">保存して閉じる</button>'
  );
  lines.push(
    '<button type="button" id="ted-apply" title="Ctrl+S。書き戻すがビューは開いたままにする">書き戻す（閉じない）</button>'
  );
  lines.push('</div>');
  lines.push('<div id="ted-toast"></div>');
  lines.push(`<script nonce="${opts.nonce}">${opts.script}</script>`);
  lines.push('</body>');
  lines.push('</html>');
  return lines.join('\n') + '\n';
}

/** カーソル位置のセル要素セレクタ（Webview と vitest が共有する形） */
export function cellSelector(position: CellPosition): string {
  return `#ted-root td[data-r="${position.row}"][data-c="${position.column}"]`;
}
