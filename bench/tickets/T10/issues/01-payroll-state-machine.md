# 01: Payroll state machine

Status: open
Blocked by: none
Verify by: unit tests on `transition(p, to)` and `IllegalTransitionError` in `src/payroll/state.ts`

## What to build
`src/payroll/state.ts` exports `class IllegalTransitionError extends Error` and `transition(p: Payroll, to: PayrollStatus): Payroll`.

## Acceptance criteria
- [ ] Allowed moves: `draft → submitted`, `submitted → draft` (sent back), `submitted → approved`, `approved → paid`.
- [ ] Every other move, including to the same status, throws `IllegalTransitionError`.
- [ ] `transition` returns a new payroll object with the new status and leaves the one passed in unchanged.
