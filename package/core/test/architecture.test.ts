/**
 * core の依存の検査。正は docs/repository-structure.md の「package/core/（ドメイン）」と
 * docs/architecture.md の「依存のルール」（ドメインの行）。
 * 文書を直したら、ここの表も一緒に直す（.steering/20261206-layer-rules/design.md の 2）。
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { findDomNames, findImports, listFiles, listTsFiles, nonTsSources, resolveRelative } from './support/sourceScan';

const srcDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');

type Folder = 'table' | 'editing' | 'document' | 'markdown' | 'clipboard' | 'index';

/** 参照する側のフォルダ → 参照してよいフォルダ（自分のフォルダは常に可） */
const MAY_DEPEND_ON: Readonly<Record<Folder, readonly Folder[]>> = {
  table: [],
  editing: ['table'],
  document: ['table', 'markdown'],
  markdown: ['table'],
  clipboard: [],
  index: ['table', 'editing', 'document', 'markdown', 'clipboard'],
};

/** clipboard/ の中で、互いに参照しないファイル（HTML と TSV の読み替えは <br> の扱いが違う） */
const CLIPBOARD_INDEPENDENT = ['clipboard/html.ts', 'clipboard/tsv.ts'];

function folderOf(file: string): Folder | undefined {
  if (file === 'index.ts') return 'index';
  const head = file.split('/')[0];
  return head !== undefined && head !== 'index' && head in MAY_DEPEND_ON ? (head as Folder) : undefined;
}

/** 1 つのファイルを検査し、違反を文で返す（空なら違反なし） */
function checkCoreFile(file: string, text: string, files: ReadonlySet<string>): string[] {
  const out: string[] = [];
  const from = folderOf(file);
  if (from === undefined) {
    return [`${file} は、決まりの表に無いフォルダにある（フォルダを足すときは、先に docs/repository-structure.md とこのテストの表を直す）`];
  }
  for (const ref of findImports(text)) {
    const at = `${file}:${ref.line}`;
    if (ref.kind === 'reference') {
      out.push(`${at} に三重スラッシュの参照 ${ref.specifier} がある（型の持ち込みは tsconfig で決める。src に置かない）`);
      continue;
    }
    if (!ref.specifier.startsWith('.')) {
      out.push(`${at} が ${ref.specifier || '（文字列でない参照先）'} を参照している（core は外部のパッケージと Node・VS Code の API に依存しない）`);
      continue;
    }
    const target = resolveRelative(file, ref.specifier, files);
    if (target === undefined) {
      out.push(`${at} の参照先 ${ref.specifier} を解決できない`);
      continue;
    }
    const to = folderOf(target);
    if (to === undefined) {
      out.push(`${at} が、決まりの表に無いフォルダの ${target} を参照している`);
      continue;
    }
    if (to !== from && !MAY_DEPEND_ON[from].includes(to)) {
      out.push(`${at} が ${target} を参照している（${from}/ は ${to}/ に依存しない）`);
      continue;
    }
    if (CLIPBOARD_INDEPENDENT.includes(file) && CLIPBOARD_INDEPENDENT.includes(target) && file !== target) {
      out.push(`${at} が ${target} を参照している（HTML と TSV の読み替えは、互いに依存しない）`);
    }
  }
  for (const dom of findDomNames(text)) {
    out.push(`${file}:${dom.line} が DOM の名前 ${dom.name} を参照している（core はブラウザの API に依存しない）`);
  }
  return out;
}

describe('core の依存の検査（docs/repository-structure.md の package/core/）', () => {
  const files = listTsFiles(srcDir);
  const fileSet = new Set(files);

  it('src のすべてのファイルが、依存のルールを守っている', () => {
    expect(files.length).toBeGreaterThan(0);
    const violations = files.flatMap((f) => checkCoreFile(f, readFileSync(join(srcDir, f), 'utf8'), fileSet));
    expect(violations).toEqual([]);
  });

  it('src に .ts 以外のソースのファイルが無い（あれば検査の外になる）', () => {
    expect(nonTsSources(listFiles(srcDir))).toEqual([]);
  });

  describe('違反を見つけられる', () => {
    const known = new Set([
      'table/table.ts',
      'editing/editSession.ts',
      'document/locate.ts',
      'markdown/parse.ts',
      'clipboard/html.ts',
      'clipboard/tsv.ts',
      'index.ts',
    ]);
    const check = (file: string, text: string): string[] => checkCoreFile(file, text, known);

    it('許されたフォルダと、同じフォルダの参照は違反にしない', () => {
      expect(check('document/locate.ts', "import { parse } from '../markdown/parse';\nimport { Table } from '../table/table';")).toEqual([]);
      expect(check('index.ts', "export { EditSession } from './editing/editSession';")).toEqual([]);
      expect(check('table/table.ts', "import type { X } from './table';")).toEqual([]);
    });

    it('table/ が editing/ を参照すると、違反として返す', () => {
      expect(check('table/table.ts', "import { EditSession } from '../editing/editSession';")).toEqual([
        'table/table.ts:1 が editing/editSession.ts を参照している（table/ は editing/ に依存しない）',
      ]);
    });

    it('型だけの参照でも、向きが違えば違反にする', () => {
      expect(check('markdown/parse.ts', "import type { Origin } from '../document/locate';")).toHaveLength(1);
    });

    it('clipboard/ の HTML と TSV が互いに参照すると、違反として返す', () => {
      expect(check('clipboard/html.ts', "import { fromTsv } from './tsv';")).toEqual([
        'clipboard/html.ts:1 が clipboard/tsv.ts を参照している（HTML と TSV の読み替えは、互いに依存しない）',
      ]);
    });

    it('パッケージ名を参照すると（vscode、zod、Node の API、動的な import、require）、違反として返す', () => {
      const text = [
        "import * as vscode from 'vscode';",
        "import { z } from 'zod';",
        "import { readFileSync } from 'node:fs';",
        "const m = import('vscode');",
        "const p = require('path');",
      ].join('\n');
      expect(check('table/table.ts', text).map((v) => v.split(' ')[0])).toEqual([
        'table/table.ts:1',
        'table/table.ts:2',
        'table/table.ts:3',
        'table/table.ts:4',
        'table/table.ts:5',
      ]);
    });

    it('DOM の名前を使うと、違反として返す', () => {
      expect(check('markdown/parse.ts', 'const el = document.createElement("div");')).toEqual([
        'markdown/parse.ts:1 が DOM の名前 document を参照している（core はブラウザの API に依存しない）',
      ]);
    });

    it('三重スラッシュの参照を置くと、違反として返す', () => {
      expect(check('table/table.ts', '/// <reference lib="dom" />')).toEqual([
        'table/table.ts:1 に三重スラッシュの参照 lib=dom がある（型の持ち込みは tsconfig で決める。src に置かない）',
      ]);
    });

    it('決まりの表に無いフォルダと、解決できない参照先は、違反として返す', () => {
      expect(check('ui/grid.ts', '')).toHaveLength(1);
      expect(check('table/table.ts', "import { x } from './missing';")).toEqual(['table/table.ts:1 の参照先 ./missing を解決できない']);
    });
  });
});
