# 01: Exact wages and the half-day rule

Status: open
Blocked by: none
Verify by: unit tests on `computeWage(days: number, dailyRateCentavos: number): number` in `src/payroll/wage.ts`

## What to build
Fix `computeWage` (same name and signature, result in integer centavos) so it is exact for every valid input, and enforce the rules below.

## Acceptance criteria
- [ ] Bug: `computeWage(2, 52005)` returns `104010` (it returns `104009` today). The result is exact for every valid input, not only this one.
- [ ] `days` may be a whole number or end in `.5` (a half day), from `0` to `31` inclusive. Any other value (`0.25`, `-1`, `32`, `NaN`, `Infinity`) throws a `RangeError`.
- [ ] `dailyRateCentavos` must be a non-negative safe integer; anything else (`395.5`, `-1`, `NaN`) throws a `RangeError`.
- [ ] A half day pays half the daily rate; a half centavo rounds up (`computeWage(0.5, 39551)` is `19776`).
- [ ] The result is always an integer number of centavos.
