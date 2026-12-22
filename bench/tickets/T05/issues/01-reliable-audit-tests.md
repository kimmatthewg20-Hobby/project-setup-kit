# 01: Make the audit tests reliable

Status: open
Blocked by: none
Verify by: `test/audit.test.ts` passing every time, also on a busy machine

## What to build
Make `test/audit.test.ts` reliable without weakening it.

## Acceptance criteria
- [ ] The three tests in `test/audit.test.ts` keep their names and still check the same behavior (batch after `flushMs`, entries close together share one batch, `flush()` empties the buffer).
- [ ] The audit tests no longer depend on real elapsed time: use fake timers (`vi.useFakeTimers()`) or an injected clock. No longer sleeps, retries or skipped tests.
- [ ] They pass every time, including on a heavily loaded machine.
- [ ] `createAuditLog`'s behavior stays the same.
