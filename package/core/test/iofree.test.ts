import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const srcDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');

function listTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...listTsFiles(p));
    else if (name.endsWith('.ts')) out.push(p);
  }
  return out;
}

describe('core は I/O を持たない（受入基準 7・Webview で動く前提）', () => {
  it('src 配下に Node 固有 API（node:* / fs / path 等）の import が無い', () => {
    const banned = /from\s+['"](node:[^'"]*|fs|path|os|child_process|process|url)['"]|require\s*\(/;
    for (const file of listTsFiles(srcDir)) {
      const text = readFileSync(file, 'utf8');
      expect(banned.test(text), `${file} が Node 固有 API を参照している`).toBe(false);
    }
  });

  it('src 配下に生の制御文字（NUL 等）を書かない', () => {
    const banned = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
    for (const file of listTsFiles(srcDir)) {
      const text = readFileSync(file, 'utf8');
      expect(banned.test(text), `${file} に生の制御文字がある`).toBe(false);
    }
  });
});
