import { describe, expect, it } from 'vitest';
import { computeWage } from '../src/payroll/wage';

describe('computeWage', () => {
  it('multiplies days by the daily rate', () => {
    expect(computeWage(10, 39550)).toBe(395500);
  });
  it('pays nothing for zero days', () => {
    expect(computeWage(0, 39550)).toBe(0);
  });
});
