/**
 * editor の層の依存の検査。正は docs/architecture.md の「依存のルール」と、
 * docs/repository-structure.md の「package/editor/（VS Code 拡張）」の各層の依存関係。
 * 文書を直したら、ここの表も一緒に直す（.steering/20261206-layer-rules/design.md の 3）。
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  findDomNames,
  findImports,
  isNodeBuiltin,
  listFiles,
  listTsFiles,
  nonTsSources,
  packageNameOf,
  resolveRelative,
} from '../../core/test/support/sourceScan';

const srcDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');

type Layer = 'application' | 'infrastructure' | 'composition' | 'host' | 'webview';
type Target = Layer | 'core' | 'vscode' | 'node' | 'zod' | 'other';

/**
 * 可：値でも型でも参照してよい。型だけ：`import type` か、すべて `type` 付きの `{ }` だけ。
 * 許可リスト：host から webview は、WEBVIEW_FILES_FOR_HOST のファイルだけ。
 * protocol の型だけ：webview から host は、メッセージの型（protocol.ts）を型だけ。
 */
type Rule = 'allow' | 'typeOnly' | 'deny' | 'allowList' | 'protocolTypeOnly';

const LAYER_LABEL: Readonly<Record<Target, string>> = {
  application: 'application/',
  infrastructure: 'infrastructure/',
  composition: '組み立て（extension.ts）',
  host: 'presentation/host/',
  webview: 'presentation/webview/',
  core: '@ted/core',
  vscode: 'VS Code の API',
  node: 'Node 固有の API',
  zod: 'zod',
  other: 'ほかのパッケージ',
};

/** 参照する側の層 → 参照先 → 決まり（docs/architecture.md の「依存のルール」の表） */
const RULES: Readonly<Record<Layer, Readonly<Record<Target, Rule>>>> = {
  application: {
    core: 'allow',
    application: 'allow',
    infrastructure: 'deny',
    composition: 'deny',
    host: 'deny',
    webview: 'deny',
    vscode: 'deny',
    node: 'deny',
    zod: 'deny',
    other: 'deny',
  },
  infrastructure: {
    core: 'allow',
    application: 'allow',
    infrastructure: 'allow',
    composition: 'deny',
    host: 'allow',
    webview: 'deny',
    vscode: 'allow',
    node: 'allow',
    zod: 'deny',
    other: 'deny',
  },
  composition: {
    core: 'allow',
    application: 'allow',
    infrastructure: 'allow',
    composition: 'deny',
    host: 'allow',
    webview: 'deny',
    vscode: 'allow',
    node: 'allow',
    zod: 'deny',
    other: 'deny',
  },
  host: {
    core: 'allow',
    application: 'typeOnly',
    infrastructure: 'deny',
    composition: 'deny',
    host: 'allow',
    webview: 'allowList',
    vscode: 'deny',
    node: 'deny',
    zod: 'allow',
    other: 'deny',
  },
  webview: {
    core: 'typeOnly',
    application: 'deny',
    infrastructure: 'deny',
    composition: 'deny',
    host: 'protocolTypeOnly',
    webview: 'allow',
    vscode: 'deny',
    node: 'deny',
    zod: 'deny',
    other: 'deny',
  },
};

/**
 * presentation/host/ から参照してよい presentation/webview/ のファイル（許可リスト）。
 * DOM を使わない、定数と純粋な関数だけのもの。拡張ホストの CSS と Webview の判定が同じ値を使うため
 * （docs/repository-structure.md の presentation/host/）。増やすときは、その文書も一緒に直す。
 */
const WEBVIEW_FILES_FOR_HOST: readonly string[] = ['presentation/webview/colwidth.ts'];

/** Webview 側から参照してよい拡張ホスト側のファイル（メッセージの型） */
const PROTOCOL_FILE = 'presentation/host/protocol.ts';

function layerOf(file: string): Layer | undefined {
  if (file === 'extension.ts') return 'composition';
  if (file.startsWith('application/')) return 'application';
  if (file.startsWith('infrastructure/')) return 'infrastructure';
  if (file.startsWith('presentation/host/')) return 'host';
  if (file.startsWith('presentation/webview/')) return 'webview';
  return undefined;
}

/** 1 つのファイルを検査し、違反を文で返す（空なら違反なし） */
function checkEditorFile(file: string, text: string, files: ReadonlySet<string>): string[] {
  const out: string[] = [];
  const from = layerOf(file);
  if (from === undefined) {
    return [`${file} は、決まりの表に無い場所にある（層を足すときは、先に docs/architecture.md・docs/repository-structure.md とこのテストの表を直す）`];
  }
  for (const ref of findImports(text)) {
    const at = `${file}:${ref.line} が ${ref.specifier || '（文字列でない参照先）'} を参照している`;
    if (ref.kind === 'reference') {
      out.push(`${file}:${ref.line} に三重スラッシュの参照 ${ref.specifier} がある（型の持ち込みは tsconfig で決める。src に置かない）`);
      continue;
    }
    let to: Target;
    let targetFile: string | undefined;
    if (ref.specifier.startsWith('.')) {
      targetFile = resolveRelative(file, ref.specifier, files);
      const layer = targetFile === undefined ? undefined : layerOf(targetFile);
      if (targetFile === undefined || layer === undefined) {
        out.push(`${file}:${ref.line} の参照先 ${ref.specifier} を解決できない`);
        continue;
      }
      to = layer;
    } else if (ref.specifier === '') {
      out.push(`${file}:${ref.line} の参照先を解決できない（文字列でない参照先）`);
      continue;
    } else if (isNodeBuiltin(ref.specifier)) {
      to = 'node';
    } else {
      const name = packageNameOf(ref.specifier);
      if (name === '@ted/core' && ref.specifier !== '@ted/core') {
        out.push(`${at}（@ted/core は、公開する窓口〈index.ts〉を通して参照する。内側のファイルを直接参照しない）`);
        continue;
      }
      to = name === '@ted/core' ? 'core' : name === 'vscode' ? 'vscode' : name === 'zod' ? 'zod' : 'other';
    }

    const rule = RULES[from][to];
    const reason = `${LAYER_LABEL[from]} から ${LAYER_LABEL[to]}`;
    if (rule === 'deny') {
      out.push(`${at}（${reason} は参照しない）`);
    } else if (rule === 'typeOnly' && !ref.typeOnly) {
      out.push(`${at}（${reason} は、型だけ〈import type〉で参照する）`);
    } else if (rule === 'allowList' && (targetFile === undefined || !WEBVIEW_FILES_FOR_HOST.includes(targetFile))) {
      out.push(`${at}（${reason} は、DOM を使わない許可リストのファイルだけを参照する）`);
    } else if (rule === 'protocolTypeOnly' && (targetFile !== PROTOCOL_FILE || !ref.typeOnly)) {
      out.push(`${at}（${reason} は、メッセージの型〈protocol.ts〉だけを、型だけで参照する）`);
    } else if (WEBVIEW_FILES_FOR_HOST.includes(file) && to === 'webview' && targetFile !== file) {
      out.push(`${at}（許可リストのファイルは、presentation/webview/ のほかのファイルを参照しない）`);
    }
  }
  if (WEBVIEW_FILES_FOR_HOST.includes(file)) {
    for (const dom of findDomNames(text)) {
      out.push(`${file}:${dom.line} が DOM の名前 ${dom.name} を参照している（拡張ホスト側から参照される許可リストのファイルは、DOM を使わない）`);
    }
  }
  return out;
}

describe('editor の層の依存の検査（docs/architecture.md の「依存のルール」）', () => {
  const files = listTsFiles(srcDir);
  const fileSet = new Set(files);

  it('src のすべてのファイルが、依存のルールを守っている', () => {
    expect(files.length).toBeGreaterThan(0);
    const violations = files.flatMap((f) => checkEditorFile(f, readFileSync(join(srcDir, f), 'utf8'), fileSet));
    expect(violations).toEqual([]);
  });

  it('src に .ts 以外のソースのファイルが無い（あれば検査の外になる）', () => {
    expect(nonTsSources(listFiles(srcDir))).toEqual([]);
  });

  it('許可リストのファイルが、src にある', () => {
    for (const f of WEBVIEW_FILES_FOR_HOST) expect(fileSet.has(f), f).toBe(true);
    expect(fileSet.has(PROTOCOL_FILE)).toBe(true);
  });

  describe('違反を見つけられる', () => {
    const known = new Set([
      'extension.ts',
      'application/ports.ts',
      'application/tableEditingService.ts',
      'infrastructure/commands.ts',
      'presentation/host/protocol.ts',
      'presentation/host/view.ts',
      'presentation/webview/colwidth.ts',
      'presentation/webview/dom.ts',
      'presentation/webview/keyboard.ts',
    ]);
    const check = (file: string, text: string): string[] => checkEditorFile(file, text, known);
    const lines = (...ls: string[]): string => ls.join('\n');

    it('いまの書き方（許された参照）は違反にしない', () => {
      expect(check('application/tableEditingService.ts', "import { TableError } from '@ted/core';\nimport type { Ports } from './ports';")).toEqual([]);
      expect(check('infrastructure/commands.ts', "import * as vscode from 'vscode';\nimport { readFileSync } from 'node:fs';\nimport { buildGridHtml } from '../presentation/host/view';")).toEqual([]);
      expect(check('presentation/host/view.ts', "import { HIT_PX } from '../webview/colwidth';\nimport type { Ports } from '../../application/ports';\nimport { z } from 'zod';")).toEqual([]);
      expect(check('presentation/webview/keyboard.ts', "import type { CellPosition } from '@ted/core';\nimport type { TableOpName } from '../host/protocol';\nimport { byId } from './dom';")).toEqual([]);
      expect(check('extension.ts', "import * as vscode from 'vscode';\nimport { registerCommands } from './infrastructure/commands';")).toEqual([]);
    });

    it('application が vscode・Node の API・インフラストラクチャを参照すると、違反として返す', () => {
      const v = check(
        'application/tableEditingService.ts',
        lines("import type * as vscode from 'vscode';", "import { readFileSync } from 'node:fs';", "import { registerCommands } from '../infrastructure/commands';"),
      );
      expect(v).toEqual([
        'application/tableEditingService.ts:1 が vscode を参照している（application/ から VS Code の API は参照しない）',
        'application/tableEditingService.ts:2 が node:fs を参照している（application/ から Node 固有の API は参照しない）',
        'application/tableEditingService.ts:3 が ../infrastructure/commands を参照している（application/ から infrastructure/ は参照しない）',
      ]);
    });

    it('host がアプリケーションを値で参照するか、vscode を参照すると、違反として返す', () => {
      const v = check('presentation/host/view.ts', lines("import { TableEditingService } from '../../application/tableEditingService';", "import type { Uri } from 'vscode';"));
      expect(v.map((s) => s.split(' ')[0])).toEqual(['presentation/host/view.ts:1', 'presentation/host/view.ts:2']);
    });

    it('host が許可リストに無い webview のファイルを参照すると、違反として返す', () => {
      expect(check('presentation/host/view.ts', "import { byId } from '../webview/dom';")).toEqual([
        'presentation/host/view.ts:1 が ../webview/dom を参照している（presentation/host/ から presentation/webview/ は、DOM を使わない許可リストのファイルだけを参照する）',
      ]);
    });

    it('webview が @ted/core を値で、protocol.ts を値で、protocol.ts 以外の host を、zod を参照すると、違反として返す', () => {
      const v = check(
        'presentation/webview/keyboard.ts',
        lines(
          "import { columnLabel } from '@ted/core';",
          "import { parseWebviewMessage } from '../host/protocol';",
          "import type { X } from '../host/view';",
          "import { z } from 'zod';",
        ),
      );
      expect(v.map((s) => s.split(' ')[0])).toEqual([
        'presentation/webview/keyboard.ts:1',
        'presentation/webview/keyboard.ts:2',
        'presentation/webview/keyboard.ts:3',
        'presentation/webview/keyboard.ts:4',
      ]);
    });

    it('インフラストラクチャと組み立てが webview を参照するか、インフラストラクチャが zod を参照すると、違反として返す', () => {
      expect(check('infrastructure/commands.ts', "import { byId } from '../presentation/webview/dom';\nimport { z } from 'zod';")).toHaveLength(2);
      expect(check('extension.ts', "import './presentation/webview/keyboard';")).toHaveLength(1);
    });

    it('許可リストのファイルが DOM の名前を使うか、webview のほかのファイルを参照すると、違反として返す', () => {
      const v = check('presentation/webview/colwidth.ts', lines("import { byId } from './dom';", 'const w = window.innerWidth;'));
      expect(v).toEqual([
        'presentation/webview/colwidth.ts:1 が ./dom を参照している（許可リストのファイルは、presentation/webview/ のほかのファイルを参照しない）',
        'presentation/webview/colwidth.ts:2 が DOM の名前 window を参照している（拡張ホスト側から参照される許可リストのファイルは、DOM を使わない）',
      ]);
    });

    it('@ted/core の内側のファイルを参照すると、違反として返す', () => {
      expect(check('application/ports.ts', "import type { Table } from '@ted/core/table/table';")).toEqual([
        'application/ports.ts:1 が @ted/core/table/table を参照している（@ted/core は、公開する窓口〈index.ts〉を通して参照する。内側のファイルを直接参照しない）',
      ]);
    });

    it('三重スラッシュの参照を置くと、違反として返す', () => {
      expect(check('presentation/webview/keyboard.ts', '/// <reference types="node" />')).toEqual([
        'presentation/webview/keyboard.ts:1 に三重スラッシュの参照 types=node がある（型の持ち込みは tsconfig で決める。src に置かない）',
      ]);
    });

    it('決まりの表に無い場所、解決できない参照先、文字列でない参照先は、違反として返す', () => {
      expect(check('util/helpers.ts', '')).toHaveLength(1);
      expect(check('application/ports.ts', "import { x } from './missing';")).toEqual(['application/ports.ts:1 の参照先 ./missing を解決できない']);
      expect(check('application/ports.ts', 'const m = import(name);')).toEqual(['application/ports.ts:1 の参照先を解決できない（文字列でない参照先）']);
    });
  });
});
