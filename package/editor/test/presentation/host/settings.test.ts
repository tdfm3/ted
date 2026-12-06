import { describe, expect, it } from 'vitest';
import {
  clampFontSize,
  DEFAULT_FONT_FAMILY,
  DEFAULT_FONT_SIZE,
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  sanitizeFontFamily,
} from '../../../src/presentation/host/settings';

describe('sanitizeFontFamily（ted.fontFamily の検査）', () => {
  it('[受入基準] 既定値を持つ。空文字 / 空白だけ / 文字列でない値は既定', () => {
    expect(DEFAULT_FONT_FAMILY).toBe('"Meiryo", "MS Gothic", sans-serif');
    expect(sanitizeFontFamily('')).toBe(DEFAULT_FONT_FAMILY);
    expect(sanitizeFontFamily('   ')).toBe(DEFAULT_FONT_FAMILY);
    expect(sanitizeFontFamily(undefined)).toBe(DEFAULT_FONT_FAMILY);
    expect(sanitizeFontFamily(null)).toBe(DEFAULT_FONT_FAMILY);
    expect(sanitizeFontFamily(12)).toBe(DEFAULT_FONT_FAMILY);
  });

  it('普通の値はそのまま（前後の空白だけ落とす）', () => {
    expect(sanitizeFontFamily('"BIZ UDGothic", sans-serif')).toBe('"BIZ UDGothic", sans-serif');
    expect(sanitizeFontFamily('  Consolas, monospace ')).toBe('Consolas, monospace');
    expect(sanitizeFontFamily('游ゴシック')).toBe('游ゴシック');
  });

  it('[受入基準] CSS の宣言を壊す文字（; { } < >）と制御文字を除く。</style> を含む値も無害化される', () => {
    expect(sanitizeFontFamily('Meiryo; color: red')).toBe('Meiryo color: red');
    expect(sanitizeFontFamily('a } body { x')).toBe('a  body  x');
    expect(sanitizeFontFamily('Meiryo</style><script>')).toBe('Meiryo/stylescript');
    expect(sanitizeFontFamily(`Mei${String.fromCharCode(0)}ryo${String.fromCharCode(10)}`)).toBe('Meiryo');
    expect(sanitizeFontFamily(';{}<>')).toBe(DEFAULT_FONT_FAMILY);
  });
});

describe('clampFontSize（ted.fontSize の検査）', () => {
  it('[受入基準] 既定 13・範囲 8〜40', () => {
    expect(DEFAULT_FONT_SIZE).toBe(13);
    expect(FONT_SIZE_MIN).toBe(8);
    expect(FONT_SIZE_MAX).toBe(40);
    expect(clampFontSize(13)).toBe(13);
    expect(clampFontSize(8)).toBe(8);
    expect(clampFontSize(40)).toBe(40);
    expect(clampFontSize(7)).toBe(8);
    expect(clampFontSize(100)).toBe(40);
    expect(clampFontSize(-5)).toBe(8);
  });

  it('整数化する', () => {
    expect(clampFontSize(13.4)).toBe(13);
    expect(clampFontSize(13.6)).toBe(14);
  });

  it('数値でない / NaN / Infinity は既定', () => {
    expect(clampFontSize('16')).toBe(DEFAULT_FONT_SIZE);
    expect(clampFontSize(undefined)).toBe(DEFAULT_FONT_SIZE);
    expect(clampFontSize(null)).toBe(DEFAULT_FONT_SIZE);
    expect(clampFontSize(Number.NaN)).toBe(DEFAULT_FONT_SIZE);
    expect(clampFontSize(Number.POSITIVE_INFINITY)).toBe(DEFAULT_FONT_SIZE);
  });
});
