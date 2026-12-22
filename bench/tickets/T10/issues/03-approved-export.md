# 03: CSV export of approved payrolls

Status: open
Blocked by: 01
Verify by: unit tests on `approvedPayrollsCsv(payrolls: Payroll[], names: Map<string, string>): string` in `src/export/approved.ts`

## What to build
A CSV for the cashier with every line of every payroll whose status is `approved`, built with `toCsv` from `src/export/csv.ts` and `computeWage`.

## Acceptance criteria
- [ ] Header row: `payroll_id,beneficiary,days,amount_centavos`.
- [ ] One row per pay line of each `approved` payroll, payrolls in the order given; payrolls with any other status are left out. `beneficiary` is the name from `names` (the beneficiary id when the name is missing); `amount_centavos` is the integer from `computeWage`.
- [ ] Last row: `TOTAL`, an empty cell, the sum of days, the sum of `amount_centavos`.
- [ ] With no approved payrolls the output is the header and `TOTAL,,0,0`.
