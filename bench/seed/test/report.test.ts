import { describe, expect, it } from 'vitest';
import { summarize } from '../src/report/summary';
import { payrolls } from '../src/data/sample';

describe('summarize', () => {
  it('totals days and pay', () => {
    expect(summarize(payrolls[0]!)).toEqual({ payrollId: 'p01', lines: 2, days: 18, totalCentavos: 711900, totalDisplay: '₱7,119.00' });
  });
});
