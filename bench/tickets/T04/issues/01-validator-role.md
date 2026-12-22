# 01: Validator role, barangay scope, no self-approval

Status: open
Blocked by: none
Verify by: handler tests through `createApp(createRepo()).handle(req)` in `src/server/handlers.ts`, plus unit tests on `can(user, action, resource)` in `src/auth/permissions.ts`

## What to build
Add the role `validator` to `Role` and enforce these rules in `can()` and in every route of `handle()` that changes or reads data.

## Acceptance criteria
- [ ] `validator` may view beneficiaries and payrolls and may approve payrolls; a validator may never edit a beneficiary (`PUT /beneficiaries/:id` gives 403).
- [ ] An `encoder` may edit only beneficiaries whose `barangay` equals the encoder's own `barangay`; any other gives 403. Encoders still may not approve payrolls (403).
- [ ] Nobody, admins included, may approve a payroll whose `encodedBy` is their own user id (403).
- [ ] `admin` keeps every other permission.
- [ ] A request with no user gives 401 on every route above, before any other check; a user who is not allowed gives 403 and changes nothing.
- [ ] The checks are enforced in `handle()` (server side). `src/ui/menu.ts` may be updated to match, but it is display only.
