import { describe, expect, it } from 'vitest';
import {
  CELL_BORDER_PX,
  CELL_MIN_EM,
  CELL_PAD_X_PX,
  clampColWidth,
  COL_MAX_EM,
  colWidthCss,
  dropWidthsOnColChange,
  fitColWidth,
  handleHitAt,
  HIT_PX,
  maxColWidthPx,
  minColWidthPx,
  toBaseWidth,
} from '../../../src/presentation/webview/colwidth';

describe('列幅の下限 / 上限（minColWidthPx / maxColWidthPx）', () => {
  it('[受入基準] 下限は 6em 相当 + padding 12 + 罫線 2、上限は 200em 相当（安全弁）', () => {
    expect(CELL_MIN_EM).toBe(6);
    expect(CELL_PAD_X_PX).toBe(12);
    expect(CELL_BORDER_PX).toBe(2);
    expect(COL_MAX_EM).toBe(200);
    expect(minColWidthPx(13)).toBe(6 * 13 + 14);
    expect(maxColWidthPx(13)).toBe(200 * 13 + 14);
    // 拡大中はセルの font-size が大きいので下限も広がる
    expect(minColWidthPx(26)).toBe(6 * 26 + 14);
  });
});

describe('handleHitAt（列ラベル右端の当たり判定）', () => {
  it('右端 6px の内側なら right、それ以外は null', () => {
    expect(HIT_PX).toBe(6);
    expect(handleHitAt(100, 0, 100, HIT_PX)).toBe('right');
    expect(handleHitAt(94, 0, 100, HIT_PX)).toBe('right');
    expect(handleHitAt(93.9, 0, 100, HIT_PX)).toBeNull();
    expect(handleHitAt(50, 0, 100, HIT_PX)).toBeNull();
    expect(handleHitAt(0, 0, 100, HIT_PX)).toBeNull();
    expect(handleHitAt(101, 0, 100, HIT_PX)).toBeNull();
  });

  it('幅の無い矩形は null', () => {
    expect(handleHitAt(10, 10, 10, HIT_PX)).toBeNull();
  });
});

describe('clampColWidth（整数化とクランプ）', () => {
  it('下限と上限に収め、整数にする', () => {
    expect(clampColWidth(150.4, 92, 2614)).toBe(150);
    expect(clampColWidth(150.5, 92, 2614)).toBe(151);
    expect(clampColWidth(10, 92, 2614)).toBe(92);
    expect(clampColWidth(-40, 92, 2614)).toBe(92);
    expect(clampColWidth(99999, 92, 2614)).toBe(2614);
  });

  it('NaN / Infinity は下限', () => {
    expect(clampColWidth(Number.NaN, 92, 2614)).toBe(92);
    expect(clampColWidth(Number.POSITIVE_INFINITY, 92, 2614)).toBe(92);
  });
});

describe('fitColWidth（内容に合わせる幅）', () => {
  it('[受入基準] 最長行を切り上げて padding + 罫線を足す', () => {
    expect(fitColWidth([100.2, 300.1, 20], 12, 2)).toBe(301 + 14);
    expect(fitColWidth([40], 12, 2)).toBe(54);
  });

  it('空配列は 0（呼び出し側が下限へ寄せる）', () => {
    expect(fitColWidth([], 12, 2)).toBe(0);
    expect(clampColWidth(fitColWidth([], 12, 2), 92, 2614)).toBe(92);
  });
});

describe('toBaseWidth（拡大率 100% 換算）', () => {
  it('zoom で割る。0 以下なら換算しない', () => {
    expect(toBaseWidth(300, 1)).toBe(300);
    expect(toBaseWidth(300, 1.5)).toBe(200);
    expect(toBaseWidth(150, 0.5)).toBe(300);
    expect(toBaseWidth(300, 0)).toBe(300);
  });
});

describe('dropWidthsOnColChange（列数が変わる update で捨てる・範囲と同じ規則）', () => {
  it('[受入基準] 列数が同じなら同内容の新しい Map、変われば空。入力は変えない', () => {
    const src = new Map([
      [0, 120],
      [2, 300],
    ]);
    const same = dropWidthsOnColChange(src, 3, 3);
    expect(same).not.toBe(src);
    expect([...same.entries()]).toEqual([...src.entries()]);
    expect(dropWidthsOnColChange(src, 3, 4).size).toBe(0);
    expect(dropWidthsOnColChange(src, 3, 2).size).toBe(0);
    expect(src.size).toBe(2);
  });
});

describe('colWidthCss（<style id="ted-colwidth"> の中身）', () => {
  it('[受入基準] 列番号の昇順で th.col と td に border-box の width / min / max を calc(W * var(--ted-zoom)) で出す', () => {
    const css = colWidthCss(
      new Map([
        [3, 240],
        [0, 120],
      ])
    );
    const lines = css.split('\n');
    expect(lines).toEqual([
      '#ted-root th.col[data-c="0"], #ted-root td[data-c="0"] { box-sizing: border-box; width: calc(120px * var(--ted-zoom)); min-width: calc(120px * var(--ted-zoom)); max-width: calc(120px * var(--ted-zoom)); }',
      '#ted-root th.col[data-c="3"], #ted-root td[data-c="3"] { box-sizing: border-box; width: calc(240px * var(--ted-zoom)); min-width: calc(240px * var(--ted-zoom)); max-width: calc(240px * var(--ted-zoom)); }',
    ]);
  });

  it('空の Map は空文字（規則なし＝自動の幅）', () => {
    expect(colWidthCss(new Map())).toBe('');
  });

  it('同じ入力から同じ文字列（決定論）', () => {
    const a = new Map([
      [1, 100],
      [0, 90],
    ]);
    const b = new Map([
      [0, 90],
      [1, 100],
    ]);
    expect(colWidthCss(a)).toBe(colWidthCss(b));
  });
});
