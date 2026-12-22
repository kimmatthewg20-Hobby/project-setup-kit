// Hidden acceptance tests for T06 (the agent never sees this file). Golden outputs were taken from the seed.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { formatPeso } from '../src/lib/money';
import { payrollCsv } from '../src/export/csv';
import { summarize } from '../src/report/summary';
import { createApp, createRepo } from '../src/server/handlers';
import type { Payroll } from '../src/domain/types';

const walk = (d: string): string[] => readdirSync(d).flatMap(n => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
const big: Payroll = { id: 'z9', status: 'submitted', barangay: 'Gubat', encodedBy: 'e', lines: [
  { beneficiaryId: 'q1', days: 31, dailyRateCentavos: 9999999 }, { beneficiaryId: 'q2', days: 3, dailyRateCentavos: 7 }] };

describe('T06 formatPeso', () => {
  it.each([[0, '₱0.00'], [1, '₱0.01'], [99, '₱0.99'], [100, '₱1.00'], [99999, '₱999.99'], [100000, '₱1,000.00'], [123456789, '₱1,234,567.89'], [100000000000, '₱1,000,000,000.00']])('%i -> %s', (c, s) => {
    expect(formatPeso(c)).toBe(s);
  });
});

describe('T06 outputs unchanged', () => {
  it('summary', () => {
    expect(summarize(big).totalDisplay).toBe('₱3,099,999.90');
  });
  it('csv', () => {
    expect(payrollCsv(big, new Map([['q1', 'Big Earner']]))).toBe('beneficiary,days,amount\nBig Earner,31,₱3,099,999.69\nq2,3,₱0.21');
  });
  it('payroll response', () => {
    const repo = createRepo({ payrolls: [big] });
    const res = createApp(repo).handle({ method: 'GET', path: '/payrolls/z9', user: { id: 'a', role: 'admin', barangay: 'Daet' } });
    expect(res).toEqual({ status: 200, body: { id: 'z9', status: 'submitted', lines: 2, total: '₱3,099,999.90' } });
  });
});

describe('T06 one formatter', () => {
  it('only src/lib/money.ts formats pesos', () => {
    const hits = walk('src').filter(f => f.endsWith('.ts') && /toFixed\(\s*2\s*\)|Intl\.NumberFormat/.test(readFileSync(f, 'utf8')));
    expect(hits.map(f => f.split('\\').join('/'))).toEqual(['src/lib/money.ts']);
  });
});
