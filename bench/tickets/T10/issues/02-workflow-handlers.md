# 02: Submit, approve and pay handlers

Status: open
Blocked by: 01
Verify by: handler tests through `createApp(createRepo()).handle(req)` on `POST /payrolls/:id/submit`, `/approve` and `/pay`

## What to build
Routes `POST /payrolls/:id/submit`, `POST /payrolls/:id/approve` (exists; rewire it) and `POST /payrolls/:id/pay`, all moving the payroll with `transition()` from ticket 01.

## Acceptance criteria
- [ ] Success gives `200` with `{ id, status }` (the new status) and saves the new status in the repo.
- [ ] A move the state machine refuses gives `409` and changes nothing.
- [ ] Submit: an encoder of the payroll's barangay, or an admin. Approve: as today (`can(user, 'payroll:approve')`). Pay: admins only. Anyone else gives `403`.
- [ ] No user gives `401`; an unknown payroll id gives `404`.
