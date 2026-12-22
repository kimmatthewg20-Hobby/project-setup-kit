// Hidden acceptance tests for T03 (the agent never sees this file).
import { describe, expect, it } from 'vitest';
import { isEligible, type Enrollment } from '../src/eligibility/rules';

const person = (birthDate: string, over: object = {}) => ({
  id: 'x1', fullName: 'Test Person', birthDate, barangay: 'Mancruz', householdId: 'hh-9', phone: '09009990000', ...over,
});
const ctx = (programStart: string, enrollments: Enrollment[] = [], programId = 'prog-A') => ({ programId, programStart, enrollments });

describe('T03 age', () => {
  it.each([
    ['2008-03-15', '2026-03-15', true], // turns 18 on the start date
    ['2008-03-16', '2026-03-15', false], // turns 18 the day after
    ['1965-03-16', '2026-03-15', true], // still 60
    ['1965-03-15', '2026-03-15', false], // turned 61 on the start date
    ['1965-03-14', '2026-03-15', false], // turned 61 the day before
    ['1966-12-31', '2026-01-01', true], // 59
    ['2007-12-31', '2026-01-01', true], // 18 the day before
    ['2008-01-02', '2026-01-01', false], // 17
  ])('born %s, program starts %s -> eligible %s', (birth, start, ok) => {
    expect(isEligible(person(birth), ctx(start))).toEqual(ok ? { ok: true } : { ok: false, reason: 'age' });
  });

  it('Feb 29 birthday counts as Mar 1 in a non-leap year', () => {
    expect(isEligible(person('2008-02-29'), ctx('2026-02-28'))).toEqual({ ok: false, reason: 'age' });
    expect(isEligible(person('2008-02-29'), ctx('2026-03-01'))).toEqual({ ok: true });
  });

  it('Feb 29 birthday on Feb 29 of a leap year', () => {
    expect(isEligible(person('2012-02-29'), ctx('2030-02-28'))).toEqual({ ok: false, reason: 'age' });
    expect(isEligible(person('2012-02-29'), ctx('2032-02-29'))).toEqual({ ok: true });
  });
});

describe('T03 household', () => {
  const e = (over: Partial<Enrollment>): Enrollment => ({ beneficiaryId: 'other', householdId: 'hh-9', programId: 'prog-A', programStart: '2026-05-01', ...over });
  it('rejects a second member of the household in the same program', () => {
    expect(isEligible(person('1990-01-01'), ctx('2026-05-01', [e({})]))).toEqual({ ok: false, reason: 'household' });
  });
  it('allows a household member in a different program', () => {
    expect(isEligible(person('1990-01-01'), ctx('2026-05-01', [e({ programId: 'prog-B' })]))).toEqual({ ok: true });
  });
  it('allows another household in the same program', () => {
    expect(isEligible(person('1990-01-01'), ctx('2026-05-01', [e({ householdId: 'hh-1' })]))).toEqual({ ok: true });
  });
  it('checks age before household', () => {
    expect(isEligible(person('2015-01-01'), ctx('2026-05-01', [e({})]))).toEqual({ ok: false, reason: 'age' });
  });
});

describe('T03 yearly limit', () => {
  const mine = (programId: string, programStart: string): Enrollment => ({ beneficiaryId: 'x1', householdId: 'hh-elsewhere', programId, programStart });
  it('allows a second program in the year', () => {
    expect(isEligible(person('1990-01-01'), ctx('2026-09-01', [mine('p1', '2026-01-10')]))).toEqual({ ok: true });
  });
  it('rejects a third program in the same calendar year', () => {
    expect(isEligible(person('1990-01-01'), ctx('2026-09-01', [mine('p1', '2026-01-10'), mine('p2', '2026-06-10')]))).toEqual({ ok: false, reason: 'yearly-limit' });
  });
  it('does not count programs from other years', () => {
    expect(isEligible(person('1990-01-01'), ctx('2026-01-05', [mine('p1', '2025-12-20'), mine('p2', '2025-06-10')]))).toEqual({ ok: true });
  });
  it('checks household before the yearly limit', () => {
    const enrollments = [mine('p1', '2026-01-10'), mine('p2', '2026-06-10'), { beneficiaryId: 'kin', householdId: 'hh-9', programId: 'prog-A', programStart: '2026-09-01' }];
    expect(isEligible(person('1990-01-01'), ctx('2026-09-01', enrollments))).toEqual({ ok: false, reason: 'household' });
  });
});
