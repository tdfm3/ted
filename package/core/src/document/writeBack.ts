/**
 * 書き戻しの計画（純粋関数）。
 *
 * 既存の表は relocate で再照合してから、変わった範囲だけを置き換える（最小差分）。
 * 新しい表は、カーソルのある行へ挿入する。
 */

import { splitLines } from './locate';
import { computeMinimalEdit } from './minimalEdit';
import type { Table } from '../table/table';
import type { ExistingOrigin, Origin } from './origin';
import { relocate } from './relocate';

export interface WriteBackEdit {
  readonly kind: 'edit';
  /** 置換範囲（文書オフセット） */
  readonly start: number;
  readonly end: number;
  readonly text: string;
  /** 書き戻し後の表の位置と本文（次回の再照合に使う） */
  readonly newStartLine: number;
  readonly newEndLine: number;
  readonly raw: string;
}

export interface WriteBackNoop {
  readonly kind: 'noop';
  readonly newStartLine: number;
  readonly newEndLine: number;
  readonly raw: string;
}

export interface WriteBackStale {
  readonly kind: 'stale';
}

export type WriteBackPlan = WriteBackEdit | WriteBackNoop | WriteBackStale;

/** 表の直後に空行が要るか（次の段落を表が飲み込まないように） */
function needsBlankAfter(text: string, end: number): boolean {
  const rest = text.slice(end);
  if (rest === '') return false;
  const m = /^\r?\n/.exec(rest);
  if (m === null) return false;
  const next = rest.slice(m[0].length);
  if (next === '') return false;
  return !/^[ \t]*(\r?\n|$)/.test(next);
}

/**
 * 新しい表をカーソル行へ挿入する計画。
 * カーソル行が空行ならその行を置き換え、非空行ならその行の直後へ入れる。
 * 前後が非空行なら空行を補い、文末に改行が無ければ足す。
 */
export function planInsert(text: string, line: number, canonical: string, eol: string): WriteBackEdit {
  const body = canonical.replace(/\n/g, eol);
  const lineCount = canonical.split('\n').length;
  const lines = splitLines(text);
  if (lines.length === 0) {
    return {
      kind: 'edit',
      start: 0,
      end: 0,
      text: body + eol,
      newStartLine: 0,
      newEndLine: lineCount - 1,
      raw: body,
    };
  }
  const index = Math.min(Math.max(Math.floor(line), 0), lines.length - 1);
  const target = lines[index]!;
  const isBlank = target.text.trim() === '';

  if (isBlank) {
    const prevNonBlank = index > 0 && lines[index - 1]!.text.trim() !== '';
    const prefix = prevNonBlank ? eol : '';
    const end = target.start + target.text.length;
    const suffix = needsBlankAfter(text, end) ? eol : '';
    const startLine = index + (prevNonBlank ? 1 : 0);
    return {
      kind: 'edit',
      start: target.start,
      end,
      text: prefix + body + suffix,
      newStartLine: startLine,
      newEndLine: startLine + lineCount - 1,
      raw: body,
    };
  }

  const at = target.start + target.text.length;
  const rest = text.slice(at);
  let suffix: string;
  if (rest === '') {
    suffix = eol;
  } else {
    const m = /^\r?\n/.exec(rest);
    const next = m === null ? '' : rest.slice(m[0].length);
    suffix = next === '' || /^[ \t]*(\r?\n|$)/.test(next) ? '' : eol;
  }
  return {
    kind: 'edit',
    start: at,
    end: at,
    text: eol + eol + body + suffix,
    newStartLine: index + 2,
    newEndLine: index + 2 + lineCount - 1,
    raw: body,
  };
}

/**
 * 書き戻したあとの出どころ。計画の新しい位置と元のテキスト、書き戻した表の内容から作る。
 * 新しい表を挿入したときも、ここから既存の表の出どころになる。
 */
export function originAfterWriteBack(plan: WriteBackEdit | WriteBackNoop, table: Table): ExistingOrigin {
  return { kind: 'existing', startLine: plan.newStartLine, endLine: plan.newEndLine, raw: plan.raw, table };
}

/** 書き戻しの計画（既存の表は最小差分・新しい表は挿入） */
export function planWriteBack(
  text: string,
  origin: Origin,
  canonical: string,
  eol: string
): WriteBackPlan {
  if (origin.kind === 'new') return planInsert(text, origin.line, canonical, eol);

  const loc = relocate(text, origin);
  if (loc === null) return { kind: 'stale' };

  const body = canonical.replace(/\n/g, eol);
  const replacement = needsBlankAfter(text, loc.end) ? body + eol : body;
  const lineCount = canonical.split('\n').length;
  const newStartLine = loc.startLine;
  const newEndLine = loc.startLine + lineCount - 1;
  const edit = computeMinimalEdit(loc.raw, replacement);
  if (edit === null) return { kind: 'noop', newStartLine, newEndLine, raw: body };
  return {
    kind: 'edit',
    start: loc.start + edit.start,
    end: loc.start + edit.end,
    text: edit.text,
    newStartLine,
    newEndLine,
    raw: body,
  };
}
