import { describe, expect, it } from 'vitest';
import { isEligible } from '../src/eligibility/rules';
import { beneficiaries } from '../src/data/sample';

const ctx = { programId: 'tupad-2026-q4', programStart: '2026-10-01', enrollments: [] };

describe('isEligible', () => {
  it('accepts a working-age beneficiary', () => {
    expect(isEligible(beneficiaries[0]!, ctx)).toEqual({ ok: true });
  });
  it('rejects someone far too young', () => {
    expect(isEligible({ ...beneficiaries[0]!, birthDate: '2015-01-01' }, ctx)).toEqual({ ok: false, reason: 'age' });
  });
});
