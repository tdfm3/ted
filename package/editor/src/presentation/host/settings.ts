/**
 * 設定値（ted.fontFamily / ted.fontSize）の既定と検査（純粋部・vscode 非依存）。
 * 拡張ホスト（infrastructure/vscodeViewAdapter.ts）が workspace.getConfiguration の値をここで検査し、view.ts が既定値をここから読む
 * （既定値を二重に持たない。package.json の contributes.configuration の既定は manifest.test.ts が突合する）。
 *
 * 値は `<style>` の文字列へ連結せず、`<html style="...">` の属性（esc 済み）か
 * `style.setProperty`（CSSOM）でだけ適用する。属性 / CSSOM は外へ逃げられないが、
 * `;` `{` `}` `<` `>` と制御文字は CSS の宣言を壊し得るので念のため落とす。
 */

/** 設定が空のときに使う既定値 */
export const DEFAULT_FONT_FAMILY = '"Meiryo", "MS Gothic", sans-serif';
export const DEFAULT_FONT_SIZE = 13;
export const FONT_SIZE_MIN = 8;
export const FONT_SIZE_MAX = 40;

/** 設定値のフォント名を CSS の font-family 値として安全な形にする。文字列でない / 空なら既定 */
export function sanitizeFontFamily(value: unknown): string {
  if (typeof value !== 'string') return DEFAULT_FONT_FAMILY;
  let out = '';
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f) continue;
    if (ch === ';' || ch === '{' || ch === '}' || ch === '<' || ch === '>') continue;
    out += ch;
  }
  out = out.trim();
  return out === '' ? DEFAULT_FONT_FAMILY : out;
}

/** 設定値の文字の大きさ（px）。数値でなければ既定、整数化して 8〜40 に収める */
export function clampFontSize(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_FONT_SIZE;
  return Math.min(Math.max(Math.round(value), FONT_SIZE_MIN), FONT_SIZE_MAX);
}
