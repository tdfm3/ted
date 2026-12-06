import { describe, expect, it } from 'vitest';
import { inspect, Table, type Alignment } from '@ted/core';
import {
  ALIGN_KEY_HINT,
  ALIGN_LABEL,
  ALIGN_MARK,
  buildCsp,
  buildGridHtml,
  buildShellHtml,
  cellSelector,
  contextAttr,
  GRID_CONTEXT,
  rootStyleAttr,
  VIEW_COLORS,
  viewTitle,
} from '../../../src/presentation/host/view';
import { CELL_MIN_EM, CELL_PAD_X_PX, HIT_PX } from '../../../src/presentation/webview/colwidth';
import { DEFAULT_FONT_FAMILY, DEFAULT_FONT_SIZE } from '../../../src/presentation/host/settings';

/** 既定のフォント設定での `<html>` の inline style */
const ROOT_STYLE = rootStyleAttr(DEFAULT_FONT_FAMILY, DEFAULT_FONT_SIZE);

const model = Table.create(
  [
    ['項目', '内容'],
    ['a', 'b'],
  ],
  ['none', 'center']
);

describe('buildCsp', () => {
  it('外部リソースを全面禁止し、スクリプトは nonce 付き inline だけ', () => {
    expect(buildCsp('N0NCE')).toBe("default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-N0NCE';");
  });
});

describe('buildGridHtml（格子）', () => {
  it('列ラベル A, B… と行ラベル 1, 2… を出し、1 行目はヘッダ行の class を持つ', () => {
    const html = buildGridHtml(model);
    expect(html).toMatch(/<th class="col" data-c="0"[^>]*>A<\/th>/);
    expect(html).toMatch(/<th class="col" data-c="1"[^>]*>B :-:<\/th>/);
    expect(html).toContain(`<th class="row" data-r="0" ${contextAttr(GRID_CONTEXT.row)}>1</th>`);
    expect(html).toContain(`<th class="row" data-r="1" ${contextAttr(GRID_CONTEXT.row)}>2</th>`);
    expect(html).toContain('<tr class="ted-header">');
    expect((html.match(/<tr/g) ?? []).length).toBe(3); // ラベル行 + 2 行
  });

  it('[受入基準] 列ラベルに配置の印（既定なし / :- / :-: / -:）と data 属性・title が付く', () => {
    const four = Table.create([['a', 'b', 'c', 'd']], ['none', 'left', 'center', 'right']);
    const html = buildGridHtml(four);
    const title = `配置: ${ALIGN_LABEL.none}（${ALIGN_KEY_HINT}）`;
    expect(html).toContain(
      `<th class="col" data-c="0" data-label="A" data-align="none" data-align-label="既定" title="${title}">A</th>`
    );
    expect(html).toContain('data-c="1" data-label="B" data-align="left" data-align-label="左寄せ" title="配置: 左寄せ（');
    expect(html).toContain('>B :-</th>');
    expect(html).toContain('data-c="2" data-label="C" data-align="center" data-align-label="中央"');
    expect(html).toContain('>C :-:</th>');
    expect(html).toContain('data-c="3" data-label="D" data-align="right" data-align-label="右寄せ"');
    expect(html).toContain('>D -:</th>');
    // Webview は th.col を数えて列数を得るので、印を足しても th.col の個数は列数のまま
    expect((html.match(/<th class="col"/g) ?? []).length).toBe(4);
  });

  it('ALIGN_MARK / ALIGN_LABEL は配置 4 種の唯一の正（Markdown の区切り行の書き方と対応）', () => {
    const aligns: Alignment[] = ['none', 'left', 'center', 'right'];
    expect(aligns.map((a) => ALIGN_MARK[a])).toEqual(['', ':-', ':-:', '-:']);
    expect(aligns.map((a) => ALIGN_LABEL[a])).toEqual(['既定', '左寄せ', '中央', '右寄せ']);
    expect(ALIGN_KEY_HINT).toContain('F2');
    expect(ALIGN_KEY_HINT).toContain('もう一度押すと既定');
  });

  it('各セルは data-r / data-c / data-v を持つ（data-v が編集開始時の値）', () => {
    const html = buildGridHtml(model);
    expect(html).toContain('<td data-r="0" data-c="0" data-v="項目" class="cell">項目</td>');
    expect(html).toContain('data-r="1" data-c="1" data-v="b"');
  });

  it('配置は class（center / right のみ）', () => {
    const html = buildGridHtml(model);
    expect(html).toContain('class="cell al-center"');
    const right = buildGridHtml(Table.create([['x']], ['right']));
    expect(right).toContain('class="cell al-right"');
  });

  it('HTML を含む値はエスケープされ、改行は <br> で表示される', () => {
    const html = buildGridHtml(Table.create([['<b>&"']], ['none']));
    expect(html).toContain('&lt;b&gt;&amp;&quot;');
    expect(html).not.toContain('<b>&');
    const multi = buildGridHtml(Table.create([['1\n2']], ['none']));
    expect(multi).toContain('>1<br>2</td>');
    expect(multi).toContain('data-v="1&#10;2"');
  });

  it('highlight が偽なら指摘の色を焼き込まない（列ラベルの title は配置の案内で、指摘とは別）', () => {
    const empty = Table.empty();
    const html = buildGridHtml(empty, inspect(empty), false);
    expect(html).not.toContain('ted-error');
    expect(html).not.toMatch(/<td[^>]*title=/);
  });

  it('highlight が真なら error のセルに色と ルール ID つきの title が付く', () => {
    const empty = Table.empty();
    const html = buildGridHtml(empty, inspect(empty), true);
    expect(html).toContain('ted-error');
    expect(html).toContain('title="TED001 表が空です');
  });

  it('同じセルに error と warning があれば error を優先する', () => {
    const issues = [
      { rule: 'TED006' as const, severity: 'warning' as const, cells: [{ row: 0, column: 0 }], params: { cell: 'A1' } },
      { rule: 'TED005' as const, severity: 'error' as const, cells: [{ row: 0, column: 0 }], params: { cell: 'A1' } },
    ];
    const html = buildGridHtml(Table.create([['x']], ['none']), issues, true);
    expect(html).toContain('ted-error');
    expect(html).not.toContain('ted-warn');
  });

  it('カーソルの class は焼き込まない（Webview 側が付ける）', () => {
    expect(buildGridHtml(model)).not.toContain('ted-cursor');
  });
});

describe('buildShellHtml（外殻）', () => {
  const html = buildShellHtml({ title: 'sample.md', bodyHtml: '<b>GRID</b>', nonce: 'N', script: 'console.log(1)' });

  it('CSP と nonce 付き inline script を持ち、外部リソースを参照しない', () => {
    expect(html).toContain(`content="${buildCsp('N')}"`);
    expect(html).toContain('<script nonce="N">console.log(1)</script>');
    expect(html).not.toContain('src="http');
    expect(html).not.toContain('<link');
  });

  it('格子 / 入力欄 / 下部バー / トーストを持つ', () => {
    for (const id of ['ted-stage', 'ted-root', 'ted-input', 'ted-bar', 'ted-toast']) {
      expect(html, id).toContain(`id="${id}"`);
    }
    expect(html).toContain('<div id="ted-root"><b>GRID</b></div>');
  });

  it('入力欄は既定で隠れていて、日本語入力のためのフォーカス先になる', () => {
    expect(html).toContain('<textarea id="ted-input" class="hidden"');
    expect(html).toContain('spellcheck="false"');
  });

  it('[REGRESSION] 選択中の入力欄は readonly にしない（日本語の 1 文字目が化けるため）', () => {
    // readonly にすると、日本語入力の 1 文字目に IME が付かず素の英字が入った
    // （「あああ」が「aああ」になる）。削除キーは Ctrl+Shift+L / Ctrl+Shift+D で代替する
    expect(html).not.toMatch(/<textarea id="ted-input"[^>]*\sreadonly[\s>]/);
  });

  it('下部バーは「保存して閉じる」と「書き戻す（閉じない）」を持つ', () => {
    expect(html).toContain('id="ted-save-close"');
    expect(html).toContain('>保存して閉じる</button>');
    expect(html).toContain('id="ted-apply"');
    expect(html).toContain('>書き戻す（閉じない）</button>');
  });

  it('[REGRESSION] 編集中の入力欄は選択中の枠と見分けられる', () => {
    expect(VIEW_COLORS.editFill).toBe('#fffdf0');
    expect(html).toContain(`background: ${VIEW_COLORS.editFill}`);
  });

  it('タイトルはエスケープされる', () => {
    const escaped = buildShellHtml({ title: '<x>&"', bodyHtml: '', nonce: 'N', script: '' });
    expect(escaped).toContain('<title>&lt;x&gt;&amp;&quot;</title>');
  });

  it('左レールと状態表示は持たない（下部バーはボタン 2 つだけ）', () => {
    for (const id of ['ted-rail', 'ted-mode', 'ted-pos', 'ted-zoom', 'ted-diag', 'ted-status', 'ted-version']) {
      expect(html, id).not.toContain(`id="${id}"`);
    }
    const bar = /<div id="ted-bar">([\s\S]*?)<\/div>/.exec(html)?.[1] ?? '';
    expect((bar.match(/<button /g) ?? []).length).toBe(2);
    expect(bar).not.toContain('<span');
    expect(html).not.toContain('ted-rail');
  });

  it('版を渡すと <html> の data 属性に載る（Webview が起動時にコンソールへ出す）', () => {
    expect(html).toContain(`<html lang="ja" ${ROOT_STYLE}>`);
    const withVersion = buildShellHtml({ title: 't', bodyHtml: '', nonce: 'N', script: '', version: '0.1.5' });
    expect(withVersion).toContain(`<html lang="ja" data-ted-version="0.1.5" ${ROOT_STYLE}>`);
    expect(html).not.toContain('data-ted-version');
  });
});

describe('右クリックメニューの区分（data-vscode-context）', () => {
  it('[受入基準] th.col と td の文字列は変えない（つまみ要素も td の属性も増えない）', () => {
    const html = buildGridHtml(model);
    expect(html).toContain('<td data-r="0" data-c="0" data-v="項目" class="cell">項目</td>');
    expect(html).not.toMatch(/<td[^>]*data-vscode-context/);
    expect(html).not.toMatch(/<th class="col"[^>]*data-vscode-context/);
    expect(html).not.toContain('ted-colgrip');
  });

  it('[受入基準] table = cell / thead = column / th.row = row の区分が付き、JSON は属性値としてエスケープされる', () => {
    const html = buildGridHtml(model);
    expect(html).toContain('<table class="ted-grid" data-vscode-context="{&quot;webviewSection&quot;:&quot;cell&quot;}">');
    expect(html).toContain('<thead data-vscode-context="{&quot;webviewSection&quot;:&quot;column&quot;}">');
    expect((html.match(/<th class="row" data-r="\d+" data-vscode-context="\{&quot;webviewSection&quot;:&quot;row&quot;\}">/g) ?? []).length).toBe(2);
    expect(contextAttr({ a: 'x"y', b: true })).toBe('data-vscode-context="{&quot;a&quot;:&quot;x\\&quot;y&quot;,&quot;b&quot;:true}"');
  });

  it('GRID_CONTEXT は区分の唯一の正（body が既定項目を隠し、入力欄だけ戻す）', () => {
    expect(GRID_CONTEXT.body).toEqual({ preventDefaultContextMenuItems: true });
    expect(GRID_CONTEXT.table).toEqual({ webviewSection: 'cell' });
    expect(GRID_CONTEXT.thead).toEqual({ webviewSection: 'column' });
    expect(GRID_CONTEXT.row).toEqual({ webviewSection: 'row' });
    expect(GRID_CONTEXT.input).toEqual({ webviewSection: 'input', preventDefaultContextMenuItems: false });
  });

  it('外殻の body は既定項目を隠し、入力欄は input の区分で既定項目を残す', () => {
    const html = buildShellHtml({ title: 't', bodyHtml: '', nonce: 'N', script: '' });
    expect(html).toContain(`<body ${contextAttr(GRID_CONTEXT.body)}>`);
    expect(html).toMatch(new RegExp(`<textarea id="ted-input"[^>]* ${contextAttr(GRID_CONTEXT.input).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}>`));
  });
});

describe('列幅・フォント設定・拡大率の外殻', () => {
  const html = buildShellHtml({ title: 't', bodyHtml: '', nonce: 'N', script: '' });

  it('[受入基準] <html> に 3 つの CSS 変数（既定値）。設定値は属性へエスケープして置き、<style> の文字列へは連結しない', () => {
    expect(ROOT_STYLE).toBe(`style="--ted-font-family: &quot;Meiryo&quot;, &quot;MS Gothic&quot;, sans-serif; --ted-font-size: 13px; --ted-zoom: 1;"`);
    expect(html).toContain(`<html lang="ja" ${ROOT_STYLE}>`);
    const custom = buildShellHtml({ title: 't', bodyHtml: '', nonce: 'N', script: '', fontFamily: 'A<b>&"', fontSize: 20 });
    expect(custom).toContain('style="--ted-font-family: A&lt;b&gt;&amp;&quot;; --ted-font-size: 20px; --ted-zoom: 1;"');
    expect(custom).not.toContain('<b>&');
    // <style> の中に設定値は現れない（変数参照だけ）
    const style = /<style>([\s\S]*?)<\/style>/.exec(custom)?.[1] ?? '';
    expect(style).not.toContain('A&lt;b&gt;');
    expect(style).toContain('font-family: var(--ted-font-family)');
  });

  it('[受入基準] 文字の大きさが変わるのはセル（td）と入力欄だけ。行 / 列ラベルは 11px のまま', () => {
    expect(html).toContain('table.ted-grid td { font-size: calc(var(--ted-font-size) * var(--ted-zoom)); }');
    expect(html).toMatch(/#ted-input \{[^}]*font-size: calc\(var\(--ted-font-size\) \* var\(--ted-zoom\)\);/);
    expect(html).not.toMatch(/#ted-input \{[^}]*font-size: inherit/);
    expect(html).toMatch(/th\.col, table\.ted-grid th\.row, table\.ted-grid th\.corner \{[^}]*font-size: 11px; \}/);
    expect(html).toContain('body { margin: 0 16px 16px 0; background: #fff; color: #222; font-family: var(--ted-font-family); font-size: 13px; }');
    // 計測要素もセルと同じ font-size（内容に合わせる幅の計測が拡大率に追随する）
    expect(html).toMatch(/#ted-measure \{[^}]*white-space: pre;[^}]*font-size: calc\(var\(--ted-font-size\) \* var\(--ted-zoom\)\);/);
    expect(html).toContain('<span id="ted-measure"></span>');
  });

  it('[受入基準] 列ラベルは折り返さず、右端 HIT_PX の ::after が col-resize の当たり判定。ドラッグ中は html.ted-resizing', () => {
    expect(html).toContain('table.ted-grid th.col { white-space: nowrap; }');
    expect(html).toContain(`table.ted-grid th.col::after { content: ''; position: absolute; top: 0; bottom: 0; right: 0; width: ${HIT_PX}px; cursor: col-resize; }`);
    expect(html).toContain('html.ted-resizing, html.ted-resizing * { cursor: col-resize; user-select: none; }');
    // colwidth.ts の定数は GRID_CSS と一致する（下限 6em・左右 padding 6px × 2）
    expect(html).toContain(`table.ted-grid td { min-width: ${CELL_MIN_EM}em;`);
    expect(html).toContain(`padding: 2px ${CELL_PAD_X_PX / 2}px;`);
  });

  it('[受入基準] 手動の列幅用の <style id="ted-colwidth"> が <head> にある（#ted-root の外なので update で消えない）', () => {
    const at = html.indexOf('<style id="ted-colwidth"></style>');
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(html.indexOf('<body'));
    expect(at).toBeGreaterThan(html.indexOf('</style>')); // 本体の <style> の後
  });

  it('「保存して閉じる」の title に Ctrl+Shift+S を併記する', () => {
    expect(html).toContain('id="ted-save-close" title="Ctrl+Shift+S。');
  });

  it('[REGRESSION] CSS 詳細度の並び順（既定 → ヘッダ行 → 列範囲 → warn → error）を保つ。td の font-size 行は既定の直後', () => {
    const base = html.indexOf('table.ted-grid td { min-width');
    const font = html.indexOf('table.ted-grid td { font-size');
    const header = html.indexOf('table.ted-grid tr.ted-header td {');
    expect(base).toBeLessThan(font);
    expect(font).toBeLessThan(header);
  });
});

describe('cellSelector（Webview と共有するセレクタ）', () => {
  it('data 属性でセルを指す', () => {
    expect(cellSelector({ row: 2, column: 3 })).toBe('#ted-root td[data-r="2"][data-c="3"]');
  });
});

describe('VIEW_COLORS（色の唯一の正）', () => {
  it('格子の CSS が同じ定数を読む（出力バイト不変）', () => {
    const html = buildShellHtml({ title: 't', bodyHtml: '', nonce: 'N', script: '' });
    expect(VIEW_COLORS.cursor).toBe('#0b5cad');
    expect(html).toContain(`table.ted-grid td.ted-cursor { outline: 2px solid ${VIEW_COLORS.cursor}; outline-offset: -2px; }`);
    expect(html).toContain(`table.ted-grid tr.ted-header td { font-weight: bold; background: ${VIEW_COLORS.headerFill}; }`);
    expect(html).toContain(`table.ted-grid tr td.ted-error { background: ${VIEW_COLORS.errorFill}; box-shadow: inset 0 0 0 1px ${VIEW_COLORS.error}; }`);
    expect(html).toContain(`table.ted-grid tr td.ted-warn { background: ${VIEW_COLORS.warnFill}; box-shadow: inset 0 0 0 1px ${VIEW_COLORS.warn}; }`);
  });

  /**
   * セルの地の色の優先順: 指摘（error / warn）> Ctrl+M の列範囲 > ヘッダ行 > 既定。
   * 4 つとも `table.ted-grid tr td.<class>`（+ 既定の `table.ted-grid td`）で詳細度が同じなので、
   * CSS の**並び順**がそのまま優先順になる。片方だけ `tr` を外すと詳細度が変わり、
   * 範囲を選んだ瞬間に指摘の赤 / 橙が淡青へ塗り替わる（実装中に一度そうなった）。
   */
  it('地の色の優先順が CSS の並び順（既定 → ヘッダ行 → 列範囲 → warn → error）で決まる', () => {
    const html = buildShellHtml({ title: 't', bodyHtml: '', nonce: 'N', script: '' });
    const at = (selector: string): number => {
      const i = html.indexOf(selector);
      expect(i, selector).toBeGreaterThan(0);
      return i;
    };
    const base = at('table.ted-grid td { min-width');
    const header = at('table.ted-grid tr.ted-header td {');
    const range = at('table.ted-grid tr td.ted-range,');
    const warn = at('table.ted-grid tr td.ted-warn {');
    const error = at('table.ted-grid tr td.ted-error {');
    expect(base).toBeLessThan(header);
    expect(header).toBeLessThan(range);
    expect(range).toBeLessThan(error);
    expect(range).toBeLessThan(warn);
  });
});

describe('viewTitle（ビューの題名）', () => {
  // 文言は、extension.ts の createPanel が組んでいた文と 1 文字も変えない
  it('新しい表（表の番号 0）は「新しい表」', () => {
    expect(viewTitle('sample.md', 0)).toBe('ted: sample.md 新しい表');
  });

  it('既存の表は「表 N」', () => {
    expect(viewTitle('sample.md', 2)).toBe('ted: sample.md 表 2');
  });
});
