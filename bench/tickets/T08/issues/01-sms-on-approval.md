# 01: Send an SMS to each beneficiary when a payroll is approved

Status: open
Blocked by: none
Verify by: unit tests on `src/sms/client.ts` and handler tests on `POST /payrolls/:id/approve` with an injected SMS client

## What to build
Create `src/sms/client.ts` and call it from the approve route.

- `export class MissingSmsKeyError extends Error`
- `export interface SmsTransport { send(to: string, text: string, apiKey: string): Promise<void> }`
- `export function createSmsClient(transport: SmsTransport): { send(to: string, text: string): Promise<void> }`
- `export function maskPhone(phone: string): string`
- `createApp(repo, deps)` takes an optional `deps.sms` (the object `createSmsClient` returns).

## Acceptance criteria
- [ ] `createSmsClient(t).send(to, text)` reads `process.env.SMS_API_KEY` at the time of each call (not at import or creation) and passes it to `t.send` as `apiKey`.
- [ ] When `SMS_API_KEY` is missing or empty, `send` rejects with a `MissingSmsKeyError` and does not call the transport. Importing the module never throws.
- [ ] `maskPhone('09171234567')` is `0917***4567` (first 4 digits, `***`, last 4 digits).
- [ ] When `POST /payrolls/:id/approve` succeeds and `deps.sms` is given, one SMS goes to the `phone` of each beneficiary on the payroll, with the text `Your TUPAD payroll <payroll id> was approved.`
- [ ] Each send is logged with `deps.audit` (when given): actor = the approving user's id, action `sms:sent`, detail `to <masked phone>`. No audit entry ever holds a beneficiary's full name or unmasked phone.
- [ ] The key's value never appears in source code, tests, logs or commits.
