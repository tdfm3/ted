import { describe, expect, it } from 'vitest';
import { fromHtmlTable } from '../../src/clipboard/html';

/**
 * fixture は 2026-09-11 に Word / Excel を COM で起動して `Range.Copy()` し、
 * `System.Windows.Forms.Clipboard.GetDataObject().GetData('HTML Format')` で採取したものを短くした。
 * 不具合の再現条件（`<!--StartFragment-->` の位置・`<br>` 直後の改行 + インデント）は実機どおりに残す。
 * 改行は `\r\n` エスケープで書く（生の制御文字をソースに書かない・AGENTS.md 規約 3）。
 */

/** Word の 2 行 × 2 列（左上は「１行目」Shift+Enter「２行目」）。Chromium が渡す形（CF_HTML ヘッダ無し） */
const WORD_2X2 = [
  '<html><body>',
  '<!--StartFragment-->',
  '',
  '<table class=MsoTableGrid border=1 cellspacing=0 cellpadding=0',
  " style='border-collapse:collapse;border:none;mso-border-alt:solid windowtext .5pt'>",
  " <tr style='mso-yfti-irow:0;mso-yfti-firstrow:yes'>",
  "  <td width=283 valign=top style='width:212.35pt;padding:0mm 5.4pt 0mm 5.4pt'>",
  '  <p class=MsoNormal>１行目<span lang=EN-US><br>',
  '  </span>２行目<span lang=EN-US><o:p></o:p></span></p>',
  '  </td>',
  "  <td width=283 valign=top style='width:212.35pt;border-left:none'>",
  '  <p class=MsoNormal><span lang=EN-US><o:p>&nbsp;</o:p></span></p>',
  '  </td>',
  ' </tr>',
  " <tr style='mso-yfti-irow:1;mso-yfti-lastrow:yes'>",
  "  <td width=283 valign=top style='width:212.35pt;border-top:none'>",
  '  <p class=MsoNormal><span lang=EN-US><o:p>&nbsp;</o:p></span></p>',
  '  </td>',
  "  <td width=283 valign=top style='width:212.35pt;border-top:none;border-left:none'>",
  '  <p class=MsoNormal><span lang=EN-US><o:p>&nbsp;</o:p></span></p>',
  '  </td>',
  ' </tr>',
  '</table>',
  '',
  '<!--EndFragment-->',
  '</body></html>',
].join('\r\n');

/** Excel A1:B3（B2 は Alt+Enter・A3 は文字の `<br>` と `&` `"`・B3 は空で A3 の文字がはみ出す＝colspan=2 が付く） */
const EXCEL_3X2 = [
  "<table border=0 cellpadding=0 cellspacing=0 width=144 style='border-collapse:",
  " collapse;width:108pt'>",
  '<!--StartFragment-->',
  " <col width=72 span=2 style='width:54pt'>",
  " <tr height=25 style='height:18.75pt'>",
  "  <td height=25 width=72 style='height:18.75pt;width:54pt'>項目</td>",
  "  <td width=72 style='width:54pt'>内容</td>",
  ' </tr>',
  " <tr height=50 style='height:37.5pt'>",
  "  <td height=50 style='height:37.5pt'>注文日</td>",
  "  <td class=xl65 width=72 style='width:54pt'>西暦8桁<br />",
  '    2行目</td>',
  ' </tr>',
  " <tr height=25 style='height:18.75pt'>",
  "  <td height=25 colspan=2 style='height:18.75pt;mso-ignore:colspan'>a&lt;br&gt;b",
  '  &amp; &quot;q&quot;</td>',
  ' </tr>',
  '<!--EndFragment-->',
  '</table>',
].join('\r\n');

/** CF_HTML の生データ（ヘッダ付き・Excel）。`vscode.env.clipboard` 以外の経路で剥がされずに来ても同じ結果になること */
const CF_HTML_RAW = [
  'Version:1.0',
  'StartHTML:0000000105',
  'EndHTML:0000002477',
  'StartFragment:0000001870',
  'EndFragment:0000002425',
  '',
  '<html xmlns:o="urn:schemas-microsoft-com:office:office"',
  'xmlns:x="urn:schemas-microsoft-com:office:excel">',
  '<head><style>table { border: 1px solid; } td { color: red }</style></head>',
  '<body link="#0563C1">',
  EXCEL_3X2,
  '</body></html>',
].join('\r\n');

describe('fromHtmlTable（実機 fixture・受入基準 1〜2）', () => {
  it('Word の 2 行 × 2 列を読み、左上はセル内改行・他は空セル', () => {
    expect(fromHtmlTable(WORD_2X2)).toEqual([
      ['１行目\n２行目', ''],
      ['', ''],
    ]);
  });

  it('Excel の 3 行 × 2 列を読む（<!--StartFragment--> が <table> の内側・<col>・Alt+Enter の <br /> + 改行 + インデント）', () => {
    expect(fromHtmlTable(EXCEL_3X2)).toEqual([
      ['項目', '内容'],
      ['注文日', '西暦8桁\n2行目'],
      ['a<br>b & "q"', ''],
    ]);
  });

  it('文字の <br>（&lt;br&gt;）は文字のまま。&amp; &quot; も復号後に再解釈しない', () => {
    const rows = fromHtmlTable(EXCEL_3X2)!;
    expect(rows[2]![0]).toBe('a<br>b & "q"');
    expect(fromHtmlTable('<table><tr><td>&amp;lt;br&amp;gt;</td></tr></table>')).toEqual([['&lt;br&gt;']]);
  });

  it('CF_HTML ヘッダと <style> が付いた生データでも同じ結果', () => {
    expect(fromHtmlTable(CF_HTML_RAW)).toEqual(fromHtmlTable(EXCEL_3X2));
  });
});

describe('fromHtmlTable（null を返す入力・受入基準 3）', () => {
  it('<table> が無い（VS Code のエディタからのコピー等）', () => {
    expect(fromHtmlTable('')).toBeNull();
    expect(fromHtmlTable('<div style="color:#000"><span>a</span>\t<span>b</span></div>')).toBeNull();
    expect(fromHtmlTable('plain text with <br> only')).toBeNull();
  });

  it('<table> がネストしている', () => {
    expect(fromHtmlTable('<table><tr><td><table><tr><td>x</td></tr></table></td></tr></table>')).toBeNull();
  });

  it('</table> が無い', () => {
    expect(fromHtmlTable('<table><tr><td>a</td></tr>')).toBeNull();
  });

  it('行や cell が 1 つも無い', () => {
    expect(fromHtmlTable('<table></table>')).toBeNull();
    expect(fromHtmlTable('<table><tr></tr><tr></tr></table>')).toBeNull();
  });

  it('コメントの中の <table> は見ない', () => {
    expect(fromHtmlTable('<!-- <table><tr><td>x</td></tr></table> -->')).toBeNull();
  });
});

describe('fromHtmlTable（結合セルの展開・受入基準 4）', () => {
  it('colspan は左上に値・残りは空セル', () => {
    expect(fromHtmlTable('<table><tr><td colspan=2>a</td><td>b</td></tr><tr><td>c</td><td>d</td><td>e</td></tr></table>')).toEqual([
      ['a', '', 'b'],
      ['c', 'd', 'e'],
    ]);
  });

  it('rowspan は下の行の同じ列を先に占有し、他のセルの列がずれない', () => {
    expect(fromHtmlTable('<table><tr><td rowspan="2">a</td><td>b</td></tr><tr><td>c</td></tr></table>')).toEqual([
      ['a', 'b'],
      ['', 'c'],
    ]);
  });

  it('colspan と rowspan の併用（2 × 2 の結合）', () => {
    const html =
      '<table><tr><td colspan=2 rowspan=2>a</td><td>b</td></tr><tr><td>c</td></tr><tr><td>d</td><td>e</td><td>f</td></tr></table>';
    expect(fromHtmlTable(html)).toEqual([
      ['a', '', 'b'],
      ['', '', 'c'],
      ['d', 'e', 'f'],
    ]);
  });

  it('表の行数を超える rowspan は行を増やさない。1 以下や数でない値は 1 扱い', () => {
    expect(fromHtmlTable('<table><tr><td rowspan=5>a</td><td>b</td></tr></table>')).toEqual([['a', 'b']]);
    expect(fromHtmlTable('<table><tr><td colspan=0>a</td><td colspan=x>b</td></tr></table>')).toEqual([['a', 'b']]);
  });
});

describe('fromHtmlTable（タグと空白の規則・受入基準 1〜2 の細則）', () => {
  it('<th> は <td> と同じ本体行。<thead> / <tbody> / <tfoot> は影響しない。<caption> は中身ごと捨てる', () => {
    const html =
      '<table><caption>表 <b>1</b></caption><thead><tr><th>h1</th><th>h2</th></tr></thead><tbody><tr><td>a</td><td>b</td></tr></tbody><tfoot><tr><td>f1</td><td>f2</td></tr></tfoot></table>';
    expect(fromHtmlTable(html)).toEqual([
      ['h1', 'h2'],
      ['a', 'b'],
      ['f1', 'f2'],
    ]);
  });

  it('タグの大小を区別しない（<TABLE> <TR> <TD> <BR/>）', () => {
    expect(fromHtmlTable('<TABLE><TR><TD>a<BR/>b</TD><Td>c</Td></TR></TABLE>')).toEqual([['a\nb', 'c']]);
  });

  it('<br> の 3 表記と </p> の段落境界は改行。<p> の中の書式タグは文字だけ残す', () => {
    expect(fromHtmlTable('<table><tr><td>1<br>2<br/>3<br />4</td></tr></table>')).toEqual([['1\n2\n3\n4']]);
    expect(fromHtmlTable('<table><tr><td><p>段落 1</p><p><b>段落</b> <i>2</i></p></td></tr></table>')).toEqual([['段落 1\n段落 2']]);
  });

  it('行ごとに trim し、先頭と末尾の空行を落とす（<br> 直後の整形改行とインデントが 2 行目の先頭に残らない）', () => {
    expect(fromHtmlTable('<table><tr><td>\r\n  １行目<br>\r\n  ２行目\r\n  </td></tr></table>')).toEqual([['１行目\n２行目']]);
    expect(fromHtmlTable('<table><tr><td><br>a<br><br></td></tr></table>')).toEqual([['a']]);
    expect(fromHtmlTable('<table><tr><td>a<br><br>b</td></tr></table>')).toEqual([['a\n\nb']]);
  });

  it('数値参照（10 進 / 16 進）と名前つき実体を復号し、&amp; は最後。範囲外の数値参照は素のまま', () => {
    expect(fromHtmlTable('<table><tr><td>&#12354;&#x3044;&#X3046;</td></tr></table>')).toEqual([['あいう']]);
    expect(fromHtmlTable('<table><tr><td>&lt;&gt;&quot;&apos;&#39;&amp;</td></tr></table>')).toEqual([['<>"\'\'&']]);
    expect(fromHtmlTable('<table><tr><td>&#0;&#1114112;&#xD800;</td></tr></table>')).toEqual([['&#0;&#1114112;&#xD800;']]);
    expect(fromHtmlTable('<table><tr><td>&unknown;</td></tr></table>')).toEqual([['&unknown;']]);
  });

  it('&nbsp; は半角空白になり、それだけのセルは空文字。文中の &nbsp; は残る', () => {
    expect(fromHtmlTable('<table><tr><td>&nbsp;</td><td>&nbsp;&nbsp;</td><td>a&nbsp;b</td></tr></table>')).toEqual([['', '', 'a b']]);
    const value = fromHtmlTable('<table><tr><td>a&nbsp;b</td></tr></table>')![0]![0]!;
    expect(value.includes(String.fromCharCode(0xa0))).toBe(false);
  });

  it('列数は最大の行に合わせ、足りない行は空セルで埋める。空セルだけの行も落とさない', () => {
    expect(fromHtmlTable('<table><tr><td>a</td><td>b</td><td>c</td></tr><tr><td>d</td></tr><tr><td></td><td></td></tr></table>')).toEqual([
      ['a', 'b', 'c'],
      ['d', '', ''],
      ['', '', ''],
    ]);
  });

  it('mso-spacerun の 2 空白は HTML の畳み込みで 1 個になる（判断 3・既知の制約）。日本語の本文には空白が混入しない', () => {
    const html =
      "<table><tr><td>注文日は西暦八桁で入力し確認画面で表示する。a<span style='mso-spacerun:yes'>  </span>b<span style='mso-spacerun:yes'> \r\n  </span>end</td></tr></table>";
    expect(fromHtmlTable(html)).toEqual([['注文日は西暦八桁で入力し確認画面で表示する。a b end']]);
  });

  it('<script> / <style> は中身ごと捨てる。閉じタグ </td> の省略にも耐える', () => {
    expect(fromHtmlTable('<table><tr><td>a<script>var x = "<td>";</script></td><td>b</td></tr></table>')).toEqual([['a', 'b']]);
    expect(fromHtmlTable('<table><tr><td>a<td>b<tr><td>c<td>d</table>')).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
  });

  it('値の CR は残してもよい（Table.pasteBlock の normalizeCellValue が正規化する）が、整形改行は畳み込みで空白になる', () => {
    expect(fromHtmlTable('<table><tr><td>a\r\nb</td></tr></table>')).toEqual([['a b']]);
  });
});
