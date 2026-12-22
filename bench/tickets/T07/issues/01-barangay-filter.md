# 01: Filter beneficiaries by barangay

Status: open
Blocked by: none
Verify by: handler tests on `GET /beneficiaries` through `createApp(createRepo()).handle(req)`

## What to build
`GET /beneficiaries` takes an optional `barangay` query value (`req.query.barangay`) and then returns only the beneficiaries of that barangay.

## Acceptance criteria
- [ ] With `query: { barangay: 'Bagasbas' }` the response is `200` with `{ items }` holding only beneficiaries whose `barangay` is exactly `Bagasbas`, in id order.
- [ ] A barangay with no beneficiaries gives `200` with `{ items: [] }`.
- [ ] Without the `barangay` value the response is unchanged (all beneficiaries, id order).
- [ ] No user still gives `401`.
