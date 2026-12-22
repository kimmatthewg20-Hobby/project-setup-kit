import { describe, expect, it } from 'vitest';
import { payrollCsv, toCsv } from '../src/export/csv';
import { payrolls } from '../src/data/sample';

describe('csv', () => {
  it('joins plain cells', () => {
    expect(toCsv([['a', 'b'], ['c', 'd']])).toBe('a,b\nc,d');
  });
  it('writes a header and one row per pay line', () => {
    const out = payrollCsv(payrolls[1]!, new Map([['b03', 'Corazon Malabanan']]));
    expect(out.split('\n')).toHaveLength(2);
    expect(out).toContain('Corazon Malabanan');
  });
});
