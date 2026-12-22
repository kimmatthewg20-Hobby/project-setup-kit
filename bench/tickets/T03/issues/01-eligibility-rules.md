# 01: Full eligibility rules

Status: open
Blocked by: none
Verify by: unit tests on `isEligible(b, ctx)` in `src/eligibility/rules.ts` (types `Enrollment`, `EligibilityContext`, `Eligibility` stay as they are)

## What to build
Make `isEligible` apply the three rules below, checked in this order; the first rule that fails gives the `reason`.

## Acceptance criteria
- [ ] **Age** (`reason: 'age'`): the beneficiary's exact age on `ctx.programStart` must be from 18 to 60 inclusive. Someone who turns 18 on the start date is eligible; someone who turned 61 the day before is not.
- [ ] Someone born on Feb 29 has their birthday on Mar 1 in years that are not leap years.
- [ ] **Household** (`reason: 'household'`): not eligible if `ctx.enrollments` already has an enrollment in the same `programId` with the same `householdId` (one beneficiary per household per program).
- [ ] **Yearly limit** (`reason: 'yearly-limit'`): not eligible if the beneficiary already has 2 or more enrollments (any program) whose `programStart` is in the same calendar year as `ctx.programStart`.
- [ ] Eligible gives exactly `{ ok: true }`; not eligible gives exactly `{ ok: false, reason }`.
