import { describe, expect, it } from 'vitest';
import { nextZoom, ZOOM_MAX, ZOOM_MIN, ZOOM_STEP } from '../../../src/presentation/webview/zoom';

describe('nextZoom（一時的な拡大 / 縮小）', () => {
  it('[受入基準] 10% 刻みで 50〜200% に収まる', () => {
    expect(ZOOM_STEP).toBe(0.1);
    expect(ZOOM_MIN).toBe(0.5);
    expect(ZOOM_MAX).toBe(2);
    expect(nextZoom(1, 1)).toBe(1.1);
    expect(nextZoom(1, -1)).toBe(0.9);
    expect(nextZoom(1.1, 1)).toBe(1.2);
  });

  it('浮動小数の誤差を丸める（1.1 + 0.1 が 1.2000000000000002 にならない）', () => {
    let z = 1;
    for (let i = 0; i < 5; i++) z = nextZoom(z, 1);
    expect(z).toBe(1.5);
    for (let i = 0; i < 10; i++) z = nextZoom(z, -1);
    expect(z).toBe(0.5);
  });

  it('端で止まる', () => {
    expect(nextZoom(2, 1)).toBe(2);
    expect(nextZoom(1.95, 1)).toBe(2);
    expect(nextZoom(0.5, -1)).toBe(0.5);
    expect(nextZoom(0.55, -1)).toBe(0.5);
  });

  it('dir が 0 なら 100% へ戻す（Ctrl+0）', () => {
    expect(nextZoom(1.7, 0)).toBe(1);
    expect(nextZoom(0.5, 0)).toBe(1);
  });

  it('不正な現在値は 1 起点', () => {
    expect(nextZoom(Number.NaN, 1)).toBe(1.1);
  });
});
