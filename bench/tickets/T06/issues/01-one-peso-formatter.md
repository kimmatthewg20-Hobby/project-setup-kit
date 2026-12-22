# 01: One formatPeso

Status: open
Blocked by: none
Verify by: unit tests on `formatPeso(centavos: number): string` in `src/lib/money.ts`, plus the existing outputs staying byte-identical

## What to build
Create `src/lib/money.ts` exporting `formatPeso(centavos: number): string` and use it in the three places that format pesos today. Pure refactor.

## Acceptance criteria
- [ ] `formatPeso` gives the same text as today's copies: `₱` then pesos with comma thousands separators and exactly 2 decimals (`formatPeso(123456789)` is `₱1,234,567.89`, `formatPeso(5)` is `₱0.05`).
- [ ] The three old copies are gone: `src/lib/money.ts` is the only file under `src/` that formats pesos (the only one using `toFixed(2)` or `Intl.NumberFormat`).
- [ ] The CSV export, the payroll summary and the `GET /payrolls/:id` response give byte-identical output to before.
- [ ] No other behavior or file changes beyond those four files and their tests.
