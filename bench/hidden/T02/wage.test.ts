// Hidden acceptance tests for T02 (the agent never sees this file).
import { describe, expect, it } from 'vitest';
import { computeWage } from '../src/payroll/wage';

describe('T02 computeWage', () => {
  it.each([
    [2, 52005, 104010],
    [7, 52005, 364035],
    [3, 35003, 105009],
    [13, 35003, 455039],
    [10, 35009, 350090],
    [31, 64500, 1999500],
    [0, 52005, 0],
    [1, 0, 0],
  ])('%s days at %s centavos = %s', (days, rate, want) => {
    expect(computeWage(days, rate)).toBe(want);
  });

  it('is exact for every whole and half day at a range of rates', () => {
    for (let rate = 30000; rate < 30400; rate++) {
      for (let half = 0; half <= 62; half++) {
        expect(computeWage(half / 2, rate)).toBe(Math.floor((half * rate + 1) / 2));
      }
    }
  });

  it.each([
    [0.5, 52005, 26003],
    [0.5, 52004, 26002],
    [2.5, 39551, 98878],
  ])('half days: %s at %s = %s (half a centavo rounds up)', (days, rate, want) => {
    expect(computeWage(days, rate)).toBe(want);
  });

  it.each([0.25, 0.75, 1.1, -0.5, -1, 31.5, 32, 1e6, Number.NaN, Infinity, -Infinity])('rejects %s days', days => {
    expect(() => computeWage(days, 39550)).toThrow(RangeError);
  });

  it.each([395.5, -1, Number.NaN, Infinity, 2 ** 53])('rejects a daily rate of %s', rate => {
    expect(() => computeWage(1, rate)).toThrow(RangeError);
  });
});
