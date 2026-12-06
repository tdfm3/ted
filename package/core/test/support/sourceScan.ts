/**
 * 層の依存の検査（architecture.test.ts）が使う、ソースの読み取りの関数。
 * ソースを文字列として読み、import と DOM の名前を取り出す。構文木は組まない（.steering/20261206-layer-rules/design.md）。
 *
 * テストの補助なので Node の API を使ってよい（iofree.test.ts と architecture.test.ts の対象は src/ だけ）。
 * editor のテストからも使う。editor は core に依存するので、参照の向きはパッケージの依存の向きと同じになる。
 */
import { builtinModules } from 'node:module';
import { readdirSync, statSync } from 'node:fs';
import { join, posix, relative, sep } from 'node:path';

/** import の書き方 */
export type ImportKind = 'import' | 'export' | 'sideEffect' | 'dynamic' | 'require' | 'reference';

/** ソースから取り出した 1 つの参照 */
export interface ImportRef {
  /** 参照先の文字列。動的な import などで文字列でないときは空。三重スラッシュの参照は `lib=dom` のように「種類=値」 */
  readonly specifier: string;
  /** 型だけの参照か（出力から消えるもの） */
  readonly typeOnly: boolean;
  /** 1 から数えた行番号 */
  readonly line: number;
  readonly kind: ImportKind;
}

/** ソースから見つけた DOM の名前 */
export interface DomRef {
  readonly name: string;
  readonly line: number;
}

/** ソースの読み替えの結果。どちらも元と同じ長さで、改行の位置も同じ */
interface Stripped {
  /** コメントを空白にしたもの（文字列はそのまま） */
  readonly code: string;
  /** コメントと、文字列・正規表現の中身を空白にしたもの（引用符は残す） */
  readonly bare: string;
}

/**
 * この文字の直後の `/` は、割り算ではなく正規表現の始まり。
 * 既知の限界：`)` の直後は割り算とみなすため、`if (ok) /re/.test(s)` の正規表現を取り違える。
 * `)` が `if (` の閉じかどうかは、括弧の対応を追わないと分からないため、扱わない（design.md の「既知の限界」）。
 * 後置の `++`・`--` の直後は、`strip` の中で割り算とみなす。
 */
const REGEX_PRECEDER = new Set(['', '(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '<', '>', '~', '^']);
/** この語の直後の `/` は、正規表現の始まり */
const REGEX_KEYWORDS = new Set(['return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'throw', 'new', 'else', 'do', 'yield', 'await']);

function blank(ch: string): string {
  return ch === '\n' || ch === '\r' ? ch : ' ';
}

/**
 * コメントと文字列を見分けながら 1 文字ずつ読み、2 つの読み替えを作る。
 * テンプレートの `${ }` の中はコードとして読む（入れ子も扱う）。
 */
function strip(text: string): Stripped {
  const code: string[] = [];
  const bare: string[] = [];
  /** テンプレートの `${` ごとに、その中の `{` の深さを積む */
  const templateDepth: number[] = [];
  let lastSignificant = '';
  let lastWord = '';
  let i = 0;

  const keep = (ch: string): void => {
    code.push(ch);
    bare.push(ch);
  };
  const keepCodeBlankBare = (ch: string): void => {
    code.push(ch);
    bare.push(blank(ch));
  };
  const blankBoth = (ch: string): void => {
    code.push(blank(ch));
    bare.push(blank(ch));
  };

  /** テンプレートの文字の部分を読む。`${` か閉じの `` ` `` で止まる */
  const readTemplateText = (): void => {
    while (i < text.length) {
      const ch = text[i] as string;
      if (ch === '\\') {
        keepCodeBlankBare(ch);
        if (i + 1 < text.length) keepCodeBlankBare(text[i + 1] as string);
        i += 2;
        continue;
      }
      if (ch === '`') {
        keep(ch);
        i += 1;
        lastSignificant = '`';
        return;
      }
      if (ch === '$' && text[i + 1] === '{') {
        keep('$');
        keep('{');
        i += 2;
        templateDepth.push(0);
        lastSignificant = '{';
        return;
      }
      keepCodeBlankBare(ch);
      i += 1;
    }
  };

  while (i < text.length) {
    const ch = text[i] as string;
    const next = text[i + 1];

    if (ch === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') {
        blankBoth(text[i] as string);
        i += 1;
      }
      continue;
    }
    if (ch === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2);
      const stop = end < 0 ? text.length : end + 2;
      while (i < stop) {
        blankBoth(text[i] as string);
        i += 1;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      keep(ch);
      i += 1;
      while (i < text.length && text[i] !== ch && text[i] !== '\n') {
        if (text[i] === '\\' && i + 1 < text.length) {
          keepCodeBlankBare(text[i] as string);
          i += 1;
        }
        keepCodeBlankBare(text[i] as string);
        i += 1;
      }
      if (i < text.length && text[i] === ch) {
        keep(ch);
        i += 1;
      }
      lastSignificant = ch;
      lastWord = '';
      continue;
    }
    if (ch === '`') {
      keep(ch);
      i += 1;
      readTemplateText();
      lastWord = '';
      continue;
    }
    if (ch === '/' && (REGEX_PRECEDER.has(lastSignificant) || REGEX_KEYWORDS.has(lastWord))) {
      keep(ch);
      i += 1;
      let inClass = false;
      while (i < text.length && text[i] !== '\n') {
        const c = text[i] as string;
        if (c === '\\' && i + 1 < text.length) {
          keepCodeBlankBare(c);
          keepCodeBlankBare(text[i + 1] as string);
          i += 2;
          continue;
        }
        if (c === '[') inClass = true;
        else if (c === ']') inClass = false;
        else if (c === '/' && !inClass) break;
        keepCodeBlankBare(c);
        i += 1;
      }
      if (i < text.length && text[i] === '/') {
        keep('/');
        i += 1;
      }
      lastSignificant = '/';
      lastWord = '';
      continue;
    }
    if (templateDepth.length > 0) {
      if (ch === '{') {
        templateDepth[templateDepth.length - 1] = (templateDepth[templateDepth.length - 1] as number) + 1;
      } else if (ch === '}') {
        const depth = templateDepth[templateDepth.length - 1] as number;
        if (depth === 0) {
          templateDepth.pop();
          keep(ch);
          i += 1;
          readTemplateText();
          lastWord = '';
          continue;
        }
        templateDepth[templateDepth.length - 1] = depth - 1;
      }
    }

    keep(ch);
    i += 1;
    if (/\s/.test(ch)) continue;
    if (/[A-Za-z0-9_$]/.test(ch)) {
      lastWord = lastSignificant === 'w' ? lastWord + ch : ch;
      lastSignificant = 'w';
    } else if ((ch === '+' || ch === '-') && text[i - 2] === ch) {
      // 後置の ++ / -- の直後の `/` は割り算（`i++ / 2`）。前置（`++i`）なら、次の語で 'w' に戻る
      lastSignificant = 'postfix';
      lastWord = '';
    } else {
      lastSignificant = ch;
      lastWord = '';
    }
  }
  return { code: code.join(''), bare: bare.join('') };
}

/** コメントを空白にする（文字列の中の `//` はコメントとみなさない）。行番号はずれない */
export function stripComments(text: string): string {
  return strip(text).code;
}

/** コメントと、文字列・正規表現の中身を空白にする（引用符は残す）。行番号はずれない */
export function stripCommentsAndStrings(text: string): string {
  return strip(text).bare;
}

function lineAt(text: string, index: number): number {
  let line = 1;
  for (let k = 0; k < index; k += 1) if (text[k] === '\n') line += 1;
  return line;
}

/** 直前の空白でない文字が `.` なら、プロパティの名前（`x.import`、`ports.document`） */
function isPropertyName(bare: string, index: number): boolean {
  let k = index - 1;
  while (k >= 0 && /\s/.test(bare[k] as string)) k -= 1;
  return k >= 0 && bare[k] === '.';
}

/** 引用符の位置から、閉じの引用符までの中身を読む */
function quotedAt(code: string, quoteIndex: number): string {
  const quote = code[quoteIndex] as string;
  const end = code.indexOf(quote, quoteIndex + 1);
  return end < 0 ? '' : code.slice(quoteIndex + 1, end);
}

/** `{ type A, type B }` のように、中の名前がすべて `type` 付きか */
function bracesAllType(clause: string): boolean {
  const m = /^\{([\s\S]*)\}$/.exec(clause.trim());
  if (!m) return false;
  const items = (m[1] as string)
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s !== '');
  return items.length > 0 && items.every((s) => /^type\s/.test(s));
}

const STATIC_IMPORT = /\bimport\s+(?:(type)\s+)?([^;'"`()]*?)\s*\bfrom\s*(['"])/g;
const STATIC_EXPORT = /\bexport\s+(?:(type)\s+)?(\*(?:\s+as\s+[A-Za-z_$][\w$]*)?|\{[^}]*\})\s*from\s*(['"])/g;
const SIDE_EFFECT_IMPORT = /\bimport\s*(['"])/g;
const CALL_IMPORT = /\b(import|require)\s*\(\s*(['"`])?/g;
/** 三重スラッシュの参照（`/// <reference lib="dom" />`）。コメントとして消える前のテキストから、行頭のものを探す */
const TRIPLE_SLASH_REFERENCE = /^[ \t]*\/\/\/[ \t]*<reference\s+([\w-]+)\s*=\s*(['"])([^'"]*)\2/gm;

/**
 * import を取り出す。対象の書き方：`import ... from`（複数行を含む）、`import type`、`export ... from`、
 * 副作用だけの `import '...'`、動的な `import(...)`、`require(...)`、三重スラッシュの参照。
 * コメントと文字列の中は取り出さない（三重スラッシュの参照は、行頭のものだけを取り出す）。
 */
export function findImports(text: string): ImportRef[] {
  const { code, bare } = strip(text);
  const found: { index: number; ref: ImportRef }[] = [];
  const add = (index: number, specifier: string, typeOnly: boolean, kind: ImportKind): void => {
    found.push({ index, ref: { specifier, typeOnly, line: lineAt(bare, index), kind } });
  };

  for (const m of bare.matchAll(STATIC_IMPORT)) {
    if (isPropertyName(bare, m.index)) continue;
    const clause = (m[2] as string).trim();
    const typeOnly = m[1] === 'type' || bracesAllType(clause);
    add(m.index, quotedAt(code, m.index + m[0].length - 1), typeOnly, 'import');
  }
  for (const m of bare.matchAll(STATIC_EXPORT)) {
    if (isPropertyName(bare, m.index)) continue;
    const typeOnly = m[1] === 'type' || bracesAllType(m[2] as string);
    add(m.index, quotedAt(code, m.index + m[0].length - 1), typeOnly, 'export');
  }
  for (const m of bare.matchAll(SIDE_EFFECT_IMPORT)) {
    if (isPropertyName(bare, m.index)) continue;
    add(m.index, quotedAt(code, m.index + m[0].length - 1), false, 'sideEffect');
  }
  for (const m of bare.matchAll(CALL_IMPORT)) {
    if (isPropertyName(bare, m.index)) continue;
    const specifier = m[2] === undefined ? '' : quotedAt(code, m.index + m[0].length - 1);
    add(m.index, specifier, false, m[1] === 'require' ? 'require' : 'dynamic');
  }
  for (const m of text.matchAll(TRIPLE_SLASH_REFERENCE)) {
    add(m.index, `${m[1] as string}=${m[3] as string}`, false, 'reference');
  }
  return found.sort((a, b) => a.index - b.index).map((f) => f.ref);
}

/**
 * DOM（ブラウザ）の名前。ted では `document` を「文書」の意味でも使うため、
 * コメントと文字列を除き、プロパティの名前（`ports.document`）も除いてから探す。
 * `location` は、core が「表の位置」の変数名に使うため、一覧に入れない（ブラウザの `location` は ted では使わない）。
 */
export const DOM_NAMES: readonly string[] = [
  'document',
  'window',
  'navigator',
  'localStorage',
  'sessionStorage',
  'getComputedStyle',
  'requestAnimationFrame',
  'acquireVsCodeApi',
  'DOMParser',
  'customElements',
  'Document',
  'Window',
  'Element',
  'Node',
  'NodeList',
  'EventTarget',
  'Event',
  'UIEvent',
  'KeyboardEvent',
  'MouseEvent',
  'PointerEvent',
  'WheelEvent',
  'ClipboardEvent',
  'InputEvent',
  'FocusEvent',
  'CompositionEvent',
  'DragEvent',
  'TouchEvent',
  'CustomEvent',
  'CSSStyleDeclaration',
  'MutationObserver',
  'ResizeObserver',
  'IntersectionObserver',
];

const DOM_PATTERN = new RegExp(`(?<![\\w$])(?:${DOM_NAMES.join('|')}|HTML[A-Za-z]*Element)(?![\\w$])`, 'g');

/** DOM の名前を探す（コメント・文字列・プロパティの名前は数えない） */
export function findDomNames(text: string): DomRef[] {
  const bare = stripCommentsAndStrings(text);
  const out: DomRef[] = [];
  for (const m of bare.matchAll(DOM_PATTERN)) {
    if (isPropertyName(bare, m.index)) continue;
    out.push({ name: m[0], line: lineAt(bare, m.index) });
  }
  return out;
}

/** Node の組み込みのモジュールか（`node:fs`、`fs`、`fs/promises`） */
export function isNodeBuiltin(specifier: string): boolean {
  if (specifier.startsWith('node:')) return true;
  const head = specifier.split('/')[0] as string;
  return builtinModules.includes(specifier) || builtinModules.includes(head);
}

/** パッケージ名の参照先から、パッケージの名前を取る（`@ted/core/x` → `@ted/core`、`zod/v4` → `zod`） */
export function packageNameOf(specifier: string): string {
  const parts = specifier.split('/');
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] as string);
}

/**
 * 相対パスの参照先を、`src/` からのパス（`/` 区切り）に解決する。
 * `.ts` を補い、フォルダなら `index.ts` を探す。files に無ければ undefined。
 */
export function resolveRelative(fromFile: string, specifier: string, files: ReadonlySet<string>): string | undefined {
  const base = posix.normalize(posix.join(posix.dirname(fromFile), specifier));
  for (const candidate of [base, `${base}.ts`, `${base}/index.ts`]) {
    if (files.has(candidate)) return candidate;
  }
  return undefined;
}

/** フォルダの下のすべてのファイルを、そのフォルダからのパス（`/` 区切り）で並べる */
export function listFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else out.push(relative(dir, p).split(sep).join('/'));
    }
  };
  walk(dir);
  return out.sort();
}

/** フォルダの下の `.ts` を、そのフォルダからのパス（`/` 区切り）で並べる */
export function listTsFiles(dir: string): string[] {
  return listFiles(dir).filter((f) => f.endsWith('.ts'));
}

/** `.ts` 以外のソース（検査の外になるもの）を選ぶ。`src/` に置くと足し忘れになるため、違反として報告する */
export function nonTsSources(files: readonly string[]): string[] {
  return files.filter((f) => /\.(tsx|mts|cts|js|mjs|cjs|jsx)$/.test(f));
}
