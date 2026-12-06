import { describe, expect, it } from 'vitest';
import { normalizeCellValue } from '../../src/table/cellValue';

describe('normalizeCellValue', () => {
  it('改行を LF にし、外側の空白を落とす（内部の改行は残す）', () => {
    expect(normalizeCellValue('  a  ')).toBe('a');
    expect(normalizeCellValue('1\r\n2')).toBe('1\n2');
    expect(normalizeCellValue('\n a \n b \n')).toBe('a \n b');
    expect(normalizeCellValue('   ')).toBe('');
  });
});
