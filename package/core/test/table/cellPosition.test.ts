import { describe, expect, it } from 'vitest';
import { cellRef, columnLabel } from '../../src/table/cellPosition';

describe('columnLabel（Excel と同じ 26 進の列ラベル）', () => {
  it('A..Z の 1 文字', () => {
    expect(columnLabel(0)).toBe('A');
    expect(columnLabel(1)).toBe('B');
    expect(columnLabel(25)).toBe('Z');
  });

  it('AA 以降の 2 文字（26 → AA / 51 → AZ / 52 → BA / 701 → ZZ）', () => {
    expect(columnLabel(26)).toBe('AA');
    expect(columnLabel(51)).toBe('AZ');
    expect(columnLabel(52)).toBe('BA');
    expect(columnLabel(701)).toBe('ZZ');
  });

  it('702 で 3 文字へ繰り上がる', () => {
    expect(columnLabel(702)).toBe('AAA');
  });

  it('連続する 60 列が重複しない', () => {
    const labels = Array.from({ length: 60 }, (_, i) => columnLabel(i));
    expect(new Set(labels).size).toBe(60);
  });
});

describe('cellRef（検査の指摘の値・問題パネルのセル表記）', () => {
  it('行は 1 始まり・列はラベル', () => {
    expect(cellRef({ row: 0, column: 0 })).toBe('A1');
    expect(cellRef({ row: 2, column: 1 })).toBe('B3');
    expect(cellRef({ row: 9, column: 26 })).toBe('AA10');
  });
});
