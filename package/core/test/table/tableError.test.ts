import { describe, expect, it } from 'vitest';
import { TableError, type TableErrorCode } from '../../src/table/tableError';

const CODES: readonly TableErrorCode[] = [
  'headerRowNotDeletable',
  'lastColumnNotDeletable',
  'rowCountMismatch',
  'pasteTooLarge',
  'noSuchColumn',
  'noSuchRow',
  'invalidTable',
];

describe('TableError', () => {
  it.each(CODES)('コード %s で作ると、code と message にそのコードを持ち、Error として扱える', (code) => {
    const e = new TableError(code);
    expect(e).toBeInstanceOf(Error);
    expect(e).toBeInstanceOf(TableError);
    expect(e.code).toBe(code);
    expect(e.message).toBe(code);
    expect(e.name).toBe('TableError');
  });

  it('params を省くと空の値になる', () => {
    expect(new TableError('noSuchRow').params).toEqual({});
  });

  it('params に渡した、文言に埋める値を持つ', () => {
    const e = new TableError('rowCountMismatch', { sourceRows: 2, tableRows: 3 });
    expect(e.params).toEqual({ sourceRows: 2, tableRows: 3 });
  });

  it('message に日本語の文言を持たない（文言は表示する側が決める）', () => {
    for (const code of CODES) {
      expect(new TableError(code).message).toMatch(/^[A-Za-z]+$/);
    }
  });
});
