import { describe, expect, it } from 'vitest';
import { periodLabel } from '../src/report/period';

describe('periodLabel', () => {
  it('prints the Philippine date of the closing instant', () => {
    expect(periodLabel('2026-12-20T17:30:00Z')).toBe('Dec 21, 2026');
  });
  it('prints a midday instant', () => {
    expect(periodLabel('2026-03-05T04:00:00Z')).toBe('Mar 5, 2026');
  });
});
