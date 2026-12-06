/**
 * 表のフォーマットチェック（純粋関数）。
 * 「保存して閉じる」/ Ctrl+S の書き戻し前に走らせ、error が 1 件でもあれば書き戻さない。
 * warning は書き戻しを止めず、問題パネルにだけ出す。
 * 指摘は規則の ID・重要度・対象のセル・文言に埋める値（params）で返し、文言は持たない（表示する側が組み立てる）。
 */

import { cellRef, columnLabel, type CellPosition } from './cellPosition';
import type { Table } from './table';

export type Severity = 'error' | 'warning';

/** 検査の規則の ID */
export type RuleId = 'TED001' | 'TED002' | 'TED003' | 'TED004' | 'TED005' | 'TED006';

/**
 * 1 件の指摘（cells は強調表示するセル）。params は文言に埋める値:
 * TED003 は row（1 始まりの行番号）か column（列ラベル）のどちらか、TED004 は name と cells（`A1, C1` の形）、
 * TED005・TED006 は cell（`A1` の形）。TED001・TED002 は空
 */
export interface TableIssue {
  readonly rule: RuleId;
  readonly severity: Severity;
  readonly cells: readonly CellPosition[];
  readonly params: Readonly<Record<string, string | number>>;
}

/** 規則の一覧（ID 順）と重要度 */
export const TED_RULES: readonly { readonly rule: RuleId; readonly severity: Severity }[] = [
  { rule: 'TED001', severity: 'error' },
  { rule: 'TED002', severity: 'warning' },
  { rule: 'TED003', severity: 'warning' },
  { rule: 'TED004', severity: 'warning' },
  { rule: 'TED005', severity: 'error' },
  { rule: 'TED006', severity: 'warning' },
];

/** 規則の重要度（正は TED_RULES） */
function severityOf(rule: RuleId): Severity {
  const entry = TED_RULES.find((r) => r.rule === rule);
  // TED_RULES はすべての RuleId を持つ。無いのは規則を足し忘れたときだけ
  if (entry === undefined) throw new Error(`TED_RULES has no ${rule}`);
  return entry.severity;
}

/** `\n` `\t` 以外の制御文字（Markdown の行構造を壊す） */
const CONTROL_CHAR = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
/** 文字として書かれた `<br>`（次に開くと改行に読み替わる＝往復不能） */
const LITERAL_BR = /<br\s*\/?>/i;

function isEmpty(value: string): boolean {
  return value.trim() === '';
}

/** 表のフォーマットチェック（ルール ID 順） */
export function inspect(table: Table): TableIssue[] {
  const rows = table.rowCount;
  const cols = table.columnCount;
  const issues: TableIssue[] = [];

  if (table.isEmpty) {
    return [
      {
        rule: 'TED001',
        severity: severityOf('TED001'),
        cells: [{ row: 0, column: 0 }],
        params: {},
      },
    ];
  }

  const header = table.rows[0] ?? [];
  if (header.every(isEmpty)) {
    issues.push({
      rule: 'TED002',
      severity: severityOf('TED002'),
      cells: header.map((_, c) => ({ row: 0, column: c })),
      params: {},
    });
  }

  for (let r = 1; r < rows; r++) {
    if (table.rows[r]!.every(isEmpty)) {
      issues.push({
        rule: 'TED003',
        severity: severityOf('TED003'),
        cells: table.rows[r]!.map((_, c) => ({ row: r, column: c })),
        params: { row: r + 1 },
      });
    }
  }
  for (let c = 0; c < cols; c++) {
    if (table.rows.every((row) => isEmpty(row[c] ?? ''))) {
      issues.push({
        rule: 'TED003',
        severity: severityOf('TED003'),
        cells: table.rows.map((_, r) => ({ row: r, column: c })),
        params: { column: columnLabel(c) },
      });
    }
  }

  const seen = new Map<string, number[]>();
  for (let c = 0; c < cols; c++) {
    const name = (header[c] ?? '').trim();
    if (name === '') continue;
    const list = seen.get(name);
    if (list === undefined) seen.set(name, [c]);
    else list.push(c);
  }
  for (const [name, columns] of seen) {
    if (columns.length < 2) continue;
    const cells = columns.map((c) => ({ row: 0, column: c }));
    issues.push({
      rule: 'TED004',
      severity: severityOf('TED004'),
      cells,
      params: { name, cells: cells.map(cellRef).join(', ') },
    });
  }

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const value = table.rows[r]![c] ?? '';
      if (CONTROL_CHAR.test(value)) {
        issues.push({
          rule: 'TED005',
          severity: severityOf('TED005'),
          cells: [{ row: r, column: c }],
          params: { cell: cellRef({ row: r, column: c }) },
        });
      }
    }
  }

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const value = table.rows[r]![c] ?? '';
      if (LITERAL_BR.test(value)) {
        issues.push({
          rule: 'TED006',
          severity: severityOf('TED006'),
          cells: [{ row: r, column: c }],
          params: { cell: cellRef({ row: r, column: c }) },
        });
      }
    }
  }

  return issues;
}

/** error だけを取り出す（書き戻しの可否判定） */
export function errorsOf(issues: readonly TableIssue[]): TableIssue[] {
  return issues.filter((i) => i.severity === 'error');
}
