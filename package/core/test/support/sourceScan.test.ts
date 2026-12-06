import { describe, expect, it } from 'vitest';
import {
  findDomNames,
  findImports,
  isNodeBuiltin,
  nonTsSources,
  packageNameOf,
  resolveRelative,
  stripComments,
  stripCommentsAndStrings,
} from './sourceScan';

/** 行の配列を、改行でつないだソースにする */
const src = (...lines: string[]): string => lines.join('\n');

describe('stripComments と stripCommentsAndStrings', () => {
  it('長さと改行の位置を変えない', () => {
    const text = src("const a = 'x'; // c", '/* 1', '2 */ const b = `t${a}`;', 'const r = /re/g;');
    for (const out of [stripComments(text), stripCommentsAndStrings(text)]) {
      expect(out.length).toBe(text.length);
      expect([...out].map((c, k) => (c === '\n') === (text[k] === '\n'))).not.toContain(false);
    }
  });

  it('コメントを消し、文字列を残す。文字列の中の // はコメントにしない', () => {
    const text = "const u = 'http://example.local'; // note";
    expect(stripComments(text).trimEnd()).toBe("const u = 'http://example.local';");
  });

  it('文字列・テンプレート・正規表現の中身を空白にし、${ } の中はコードとして残す', () => {
    const text = 'const s = `a${b + "c"}d`; const r = /x"y/;';
    expect(stripCommentsAndStrings(text)).toBe('const s = ` ${b + " "} `; const r = /   /;');
  });

  it('割り算を正規表現と取り違えない', () => {
    const text = "const h = w / 2; const q = 'x';";
    expect(stripCommentsAndStrings(text)).toBe("const h = w / 2; const q = ' ';");
  });

  it('後置の ++ と -- の後ろの / を、割り算として読む', () => {
    expect(stripCommentsAndStrings("x = i++ / 2; y = j-- / 2; s = 'a';")).toBe("x = i++ / 2; y = j-- / 2; s = ' ';");
  });

  it('前置の ++ の後ろの語の / も、割り算として読む', () => {
    expect(stripCommentsAndStrings("x = ++i / 2; s = 'a';")).toBe("x = ++i / 2; s = ' ';");
  });
});

describe('findImports', () => {
  it('import ... from を取り出す（既定・名前・名前空間）', () => {
    const refs = findImports(src("import a from './a';", "import { b } from './b';", "import * as c from 'c';"));
    expect(refs).toEqual([
      { specifier: './a', typeOnly: false, line: 1, kind: 'import' },
      { specifier: './b', typeOnly: false, line: 2, kind: 'import' },
      { specifier: 'c', typeOnly: false, line: 3, kind: 'import' },
    ]);
  });

  it('複数行にわたる import を取り出し、行番号は import の行にする', () => {
    const refs = findImports(src('// head', 'import {', '  a,', '  b,', "} from '../x';"));
    expect(refs).toEqual([{ specifier: '../x', typeOnly: false, line: 2, kind: 'import' }]);
  });

  it('複数行のコメントのあとでも、行番号がずれない', () => {
    const refs = findImports(src('/**', ' * x', ' */', "import a from 'a';"));
    expect(refs.map((r) => r.line)).toEqual([4]);
  });

  it('型だけの import を見分ける', () => {
    const refs = findImports(
      src(
        "import type { A } from 'p1';",
        "import { type A, type B } from 'p2';",
        "import { type A, B } from 'p3';",
        "import A from 'p4';",
        "import * as A from 'p5';",
        "import A, { type B } from 'p6';",
      ),
    );
    expect(refs.map((r) => [r.specifier, r.typeOnly])).toEqual([
      ['p1', true],
      ['p2', true],
      ['p3', false],
      ['p4', false],
      ['p5', false],
      ['p6', false],
    ]);
  });

  it('export ... from を取り出し、型だけを見分ける', () => {
    const refs = findImports(
      src(
        "export { a } from './a';",
        "export * from './b';",
        "export * as c from './c';",
        "export type { D } from './d';",
        "export { type E } from './e';",
      ),
    );
    expect(refs.map((r) => [r.specifier, r.typeOnly, r.kind])).toEqual([
      ['./a', false, 'export'],
      ['./b', false, 'export'],
      ['./c', false, 'export'],
      ['./d', true, 'export'],
      ['./e', true, 'export'],
    ]);
  });

  it('副作用だけの import、動的な import(...)、require(...) を取り出す', () => {
    const refs = findImports(src("import './side';", "const m = await import('./dyn');", "const r = require('fs');", 'const x = import(name);'));
    expect(refs).toEqual([
      { specifier: './side', typeOnly: false, line: 1, kind: 'sideEffect' },
      { specifier: './dyn', typeOnly: false, line: 2, kind: 'dynamic' },
      { specifier: 'fs', typeOnly: false, line: 3, kind: 'require' },
      { specifier: '', typeOnly: false, line: 4, kind: 'dynamic' },
    ]);
  });

  it('コメントと文字列の中の import を取り出さない', () => {
    const refs = findImports(
      src(
        "// import a from 'a';",
        "/* import b from 'b'; */",
        "const s = \"import c from 'c'\";",
        "const t = `import d from 'd'`;",
        "const u = 'require(\"e\")';",
      ),
    );
    expect(refs).toEqual([]);
  });

  it('三重スラッシュの参照を、種類=値で取り出す', () => {
    const refs = findImports(src('/// <reference lib="dom" />', "/// <reference types='node' />", 'const a = 1;'));
    expect(refs).toEqual([
      { specifier: 'lib=dom', typeOnly: false, line: 1, kind: 'reference' },
      { specifier: 'types=node', typeOnly: false, line: 2, kind: 'reference' },
    ]);
  });

  it('後置の ++ の後ろの割り算のあとの import を、取りこぼさない', () => {
    const refs = findImports("x = i++ / 2; import { c } from 'vscode';");
    expect(refs.map((r) => r.specifier)).toEqual(['vscode']);
  });

  it('既知の限界：) の後ろの正規表現は割り算とみなし、中の ` でテンプレートが始まって後ろの import を取りこぼす（design.md）', () => {
    // この書き方が src に入ったら、この限界を見直す合図にする
    const refs = findImports(src('if (ok) /`/.test(s);', "import { b } from 'vscode';"));
    expect(refs).toEqual([]);
  });

  it('プロパティの名前の import と require を取り出さない', () => {
    expect(findImports("obj.require('x'); obj.import('y');")).toEqual([]);
  });

  it('文の間の改行がなくても、文ごとに取り出す', () => {
    const refs = findImports("import './a'; import b from './b'; export { c } from './c';");
    expect(refs.map((r) => [r.specifier, r.kind])).toEqual([
      ['./a', 'sideEffect'],
      ['./b', 'import'],
      ['./c', 'export'],
    ]);
  });
});

describe('findDomNames', () => {
  it('DOM の名前を見つける', () => {
    const text = src('const el = document.getElementById("x") as HTMLTextAreaElement;', 'function f(e: KeyboardEvent) {}');
    expect(findDomNames(text)).toEqual([
      { name: 'document', line: 1 },
      { name: 'HTMLTextAreaElement', line: 1 },
      { name: 'KeyboardEvent', line: 2 },
    ]);
  });

  it('プロパティの名前、文字列、コメントの中は数えない', () => {
    const text = src('const d = ports.document;', "export * from './document/locate';", '// window を使わない', 'const e = a?.window;');
    expect(findDomNames(text)).toEqual([]);
  });

  it('ドメインの言葉と重なる location は数えない', () => {
    expect(findDomNames('const location = locateTable(lines);')).toEqual([]);
  });

  it('名前の一部は数えない（documentRef、HTMLish、MyEvent）', () => {
    expect(findDomNames('const documentRef = 1; const HTMLish = 2; type MyEvent = 3;')).toEqual([]);
  });
});

describe('参照先の分類', () => {
  it('isNodeBuiltin は node: と組み込みの名前を見分ける', () => {
    expect(['node:fs', 'fs', 'fs/promises', 'path', 'crypto'].map(isNodeBuiltin)).toEqual([true, true, true, true, true]);
    expect(['zod', 'vscode', '@ted/core', './fs'].map(isNodeBuiltin)).toEqual([false, false, false, false]);
  });

  it('packageNameOf はスコープ付きの名前を 2 段で取る', () => {
    expect(['@ted/core', '@ted/core/x', 'zod', 'zod/v4'].map(packageNameOf)).toEqual(['@ted/core', '@ted/core', 'zod', 'zod']);
  });

  it('nonTsSources は .ts 以外のソースだけを選ぶ', () => {
    expect(nonTsSources(['a.ts', 'b.tsx', 'c.mts', 'd.cts', 'e.js', 'f.mjs', 'g.cjs', 'h.jsx', 'i.d.ts', 'j.json'])).toEqual([
      'b.tsx',
      'c.mts',
      'd.cts',
      'e.js',
      'f.mjs',
      'g.cjs',
      'h.jsx',
    ]);
  });

  it('resolveRelative は .ts と index.ts を補い、無ければ undefined', () => {
    const files = new Set(['a/b.ts', 'a/c/index.ts', 'd.ts']);
    expect(resolveRelative('a/x.ts', './b', files)).toBe('a/b.ts');
    expect(resolveRelative('a/x.ts', './c', files)).toBe('a/c/index.ts');
    expect(resolveRelative('a/x.ts', '../d', files)).toBe('d.ts');
    expect(resolveRelative('a/x.ts', './missing', files)).toBeUndefined();
  });
});
