import { describe, expect, it } from 'vitest';
import { locateTables } from '../../src/document/locate';
import { formatTable } from '../../src/markdown/format';
import type { Table } from '../../src/table/table';
import type { ExistingOrigin, Origin } from '../../src/document/origin';
import { relocate } from '../../src/document/relocate';
import { planWriteBack } from '../../src/document/writeBack';

/**
 * 保存時に外部の整形拡張が表を組み直しても、書き戻し先を見失わないことの回帰テスト。
 *
 * 実例（2026-09-10 報告）: 利用者の VS Code 設定が
 * `"[markdown]": { "editor.defaultFormatter": "yzhang.markdown-all-in-one", "editor.formatOnSave": true }` +
 * `"markdown.extension.tableFormatter.enabled": true` + `"files.autoSave": "afterDelay"` のとき、
 * ted が書き戻して保存した直後に Markdown All in One の表整形が列幅を組み直す。
 * 追跡をテキストの完全一致だけで行っていると、次の書き戻しで「元の表が見つかりません」になり、
 * ビューを閉じることもできなくなっていた。内容（table）でも同定することで解消する。
 */

/** 全角を 2 桁で数える表示幅（Markdown All in One の表整形と同じ考え方） */
function width(s: string): number {
  let w = 0;
  for (const ch of s) {
    w += /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹯＀-｠￠-￦]/.test(ch)
      ? 2
      : 1;
  }
  return w;
}

/** 外部の整形拡張が保存時に行う「列幅を揃える」整形を模す */
function reformatTable(tableText: string, eol = '\n'): string {
  const rows = tableText.split(/\r?\n/).map((l) =>
    l
      .trim()
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((c) => c.trim())
  );
  const cols = Math.max(...rows.map((r) => r.length));
  const widths = Array.from({ length: cols }, (_, c) =>
    Math.max(3, ...rows.map((r, i) => (i === 1 ? 0 : width(r[c] ?? ''))))
  );
  return rows
    .map(
      (r, i) =>
        '| ' +
        r
          .map((cell, c) => (i === 1 ? '-'.repeat(widths[c]!) : cell + ' '.repeat(widths[c]! - width(cell))))
          .join(' | ') +
        ' |'
    )
    .join(eol);
}

function apply(text: string, plan: { start: number; end: number; text: string }): string {
  return text.slice(0, plan.start) + plan.text + text.slice(plan.end);
}

function originOf(text: string, index = 0): ExistingOrigin {
  const t = locateTables(text)[index]!;
  return {
    kind: 'existing',
    startLine: t.startLine,
    endLine: t.endLine,
    raw: t.raw,
    table: t.table,
  };
}

/** 報告された手順の元データ（列幅を揃えた手書きの表・状態欄の 3 行目は空） */
const DOC = [
  '# 拡張機能',
  '',
  '手書き',
  '',
  '| 項番 | タスク | やること       | 状態 |',
  '| ---- | ------ | -------------- | ---- |',
  '| 1    | 挨拶   | 大きな声を出す | 完了 |',
  '| 2    | 掃除   | 机を拭く       | 完了 |',
  '| 3    | 早寝   | 枕元に水を置く |  |',
  '',
  'ここまで',
].join('\n');

describe('整形拡張が表を組み直しても同定できる（relocate）', () => {
  it('体裁だけが変わった表を同じ行で見つける', () => {
    const origin = originOf(DOC);
    const t = locateTables(DOC)[0]!;
    const reformatted = DOC.slice(0, t.start) + reformatTable(formatTable(origin.table)) + DOC.slice(t.end);
    // テキストは変わっているが内容は同じ
    expect(locateTables(reformatted)[0]!.raw).not.toBe(origin.raw);
    const loc = relocate(reformatted, origin);
    expect(loc).not.toBeNull();
    expect(loc === null ? -1 : loc.startLine).toBe(origin.startLine);
  });

  it('体裁が変わり、かつ行がずれても内容が一意なら見つける', () => {
    const origin = originOf(DOC);
    const t = locateTables(DOC)[0]!;
    const reformatted = DOC.slice(0, t.start) + reformatTable(formatTable(origin.table)) + DOC.slice(t.end);
    const moved = '前書きを 2 行足す\n\n' + reformatted;
    const loc = relocate(moved, origin);
    expect(loc).not.toBeNull();
    expect(loc === null ? -1 : loc.startLine).toBe(origin.startLine + 2);
  });

  it('中身がテキスト側で書き換えられていれば従来どおり null', () => {
    const origin = originOf(DOC);
    const edited = DOC.replace('大きな声を出す', 'テキスト側で書き換えた');
    expect(relocate(edited, origin)).toBeNull();
  });

  it('同じ内容の表が 2 つあると特定できず null（誤爆させない）', () => {
    const origin = originOf(DOC);
    const t = locateTables(DOC)[0]!;
    const twice = '先頭に 1 行足す\n\n' + t.raw + '\n\n' + t.raw + '\n';
    expect(relocate(twice, origin)).toBeNull();
  });
});

describe('報告された手順 1-5 の再現（書き戻し → 保存時に再整形 → セルを空に → 書き戻し）', () => {
  it('2 回目の書き戻しが stale にならず、表の場所も追随する', () => {
    let origin: Origin = originOf(DOC);
    const first = locateTables(DOC)[0]!;
    let model: Table = first.table;

    // 手順 2-3: 状態欄の 3 行目に「まだ」を入れて書き戻す
    model = model.setCell({ row: 3, column: 3 }, 'まだ');
    const plan1 = planWriteBack(DOC, origin, formatTable(model), '\n');
    expect(plan1.kind).toBe('edit');
    if (plan1.kind !== 'edit') return;
    let doc = apply(DOC, plan1);
    origin = {
      kind: 'existing',
      startLine: plan1.newStartLine,
      endLine: plan1.newEndLine,
      raw: plan1.raw,
      table: model,
    };

    // 保存時に外部の整形拡張が走り、列幅が組み直される
    const written = locateTables(doc)[0]!;
    doc = doc.slice(0, written.start) + reformatTable(written.raw) + doc.slice(written.end);
    expect(doc).toContain('| 3    | 早寝   | 枕元に水を置く | まだ |');

    // 手順 4-5: 同じセルを空にして、もう一度書き戻す
    model = model.setCell({ row: 3, column: 3 }, '');
    const plan2 = planWriteBack(doc, origin, formatTable(model), '\n');
    expect(plan2.kind).not.toBe('stale');
    if (plan2.kind !== 'edit') return;
    const after = apply(doc, plan2);
    const result = locateTables(after)[0]!;
    expect(result.table.rows[3]).toEqual(['3', '早寝', '枕元に水を置く', '']);
    // 表以外の行は変わらない
    expect(after.split('\n')[0]).toBe('# 拡張機能');
    expect(after.trimEnd().endsWith('ここまで')).toBe(true);
  });

  it('整形 → 書き戻しを繰り返しても毎回同定できる（追跡情報を取り直す運用）', () => {
    let doc = DOC;
    let origin: ExistingOrigin = originOf(doc);
    const t = locateTables(doc)[0]!;
    let model: Table = t.table;

    for (const value of ['まだ', '', '完了', '']) {
      model = model.setCell({ row: 3, column: 3 }, value);
      const plan = planWriteBack(doc, origin, formatTable(model), '\n');
      expect(plan.kind, `value=${JSON.stringify(value)}`).not.toBe('stale');
      if (plan.kind === 'edit') doc = apply(doc, plan);
      // 保存のたびに整形拡張が走る
      const w = locateTables(doc)[0]!;
      doc = doc.slice(0, w.start) + reformatTable(w.raw) + doc.slice(w.end);
      // host は書き戻し後に文書から取り直す（editor の TableEditingService の refreshOrigin 相当）
      const now = locateTables(doc)[0]!;
      origin = {
        kind: 'existing',
        startLine: now.startLine,
        endLine: now.endLine,
        raw: now.raw,
        table: model,
      };
    }
    expect(locateTables(doc)[0]!.table.rows[3]).toEqual(['3', '早寝', '枕元に水を置く', '']);
  });
});
