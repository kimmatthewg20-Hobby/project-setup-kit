import type { Beneficiary } from '../domain/types';

export interface Enrollment {
  beneficiaryId: string;
  householdId: string;
  programId: string;
  programStart: string; // ISO date
}

export interface EligibilityContext {
  programId: string;
  programStart: string; // ISO date
  enrollments: Enrollment[];
}

export interface Eligibility {
  ok: boolean;
  reason?: 'age' | 'household' | 'yearly-limit';
}

export function isEligible(b: Beneficiary, ctx: EligibilityContext): Eligibility {
  const age = Number(ctx.programStart.slice(0, 4)) - Number(b.birthDate.slice(0, 4));
  if (age < 18 || age > 60) return { ok: false, reason: 'age' };
  return { ok: true };
}
