// Hidden acceptance tests for T01 (the agent never sees this file).
import { describe, expect, it } from 'vitest';
import { payrollCsv, toCsv } from '../src/export/csv';

describe('T01 toCsv', () => {
  it.each([
    [[['plain', 'cells']], 'plain,cells'],
    [[['a'], ['b'], ['c']], 'a\r\nb\r\nc'],
    [[['Dela Cruz, Juan', 'x']], '"Dela Cruz, Juan",x'],
    [[['She said "ok"']], '"She said ""ok"""'],
    [[['line one\nline two']], '"line one\nline two"'],
    [[['cr\rhere']], '"cr\rhere"'],
    [[['Peñafrancia', '₱1']], 'Peñafrancia,₱1'],
    [[['', '']], ','],
  ])('%j', (rows, want) => {
    expect(toCsv(rows)).toBe(want);
  });

  it.each([
    ['=HYPERLINK("http://x")', `"'=HYPERLINK(""http://x"")"`],
    ['+63 917', "'+63 917"],
    ['-cmd', "'-cmd"],
    ['@SUM(1)', "'@SUM(1)"],
    ['\tlead tab', "'\tlead tab"],
    ['\rlead cr', `"'\rlead cr"`],
    ['=1,2', `"'=1,2"`],
  ])('neutralizes formula cell %j', (value, want) => {
    expect(toCsv([[value]])).toBe(want);
  });

  it.each(['-12.50', '-7', '42', '0.5'])('leaves the plain number %s alone', n => {
    expect(toCsv([[n]])).toBe(n);
  });

  it('does not prefix a cell that only contains = later on', () => {
    expect(toCsv([['a=b']])).toBe('a=b');
  });

  it('payrollCsv uses the safe writer', () => {
    const out = payrollCsv({ id: 'p', status: 'draft', barangay: 'B', encodedBy: 'e', lines: [{ beneficiaryId: 'z', days: 1, dailyRateCentavos: 100000 }] }, new Map([['z', '=Evil, Name']]));
    expect(out).toBe(`beneficiary,days,amount\r\n"'=Evil, Name",1,"₱1,000.00"`);
  });
});
