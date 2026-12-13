# Review rules

Rules for code review in this repo, and only for review (how code is written lives in CLAUDE.md). The kit's `kit-review` reads this file as it was at the feature's start commit, never the working tree, so a run cannot loosen the rules it is judged by; Claude Code's built-in `/code-review` reads the same file. The kit's guard protects it: Kim edits it, or says "I authorize". Keep it short: every line here is read on every review.

## What Important means here
Report as Important only what would hurt a user or the data if it shipped:
- wrong behavior on the main path, or an acceptance criterion that is not met;
- data lost, corrupted or written half-way; a migration that cannot be undone safely;
- a security hole: a missing server-side authorization check, a policy (RLS) that lets another user's rows through, unvalidated input reaching a query, a shell or the file system;
- secrets or personal data in logs, error messages, responses or the client bundle;
- a crash or an unhandled error on input a real user can send.
Everything else is a Nit at most.

## Nits
Report at most 5 Nits per review, the ones most worth fixing. Say how many more were left out.

## Do not report
- Formatting, import order and anything the formatter, linter or typechecker already enforces.
- Generated files, lockfiles, snapshots and vendored code.
<!-- add this repo's own paths, e.g. src/gen/**, supabase/types.ts -->
- Naming and taste with no effect on behavior or reading.
- Test-only shortcuts in test files (fixtures, fake data), unless a test passes without proving its criterion.

## Always check
- Every new route, server action, query or command checks who is asking, on the server.
- Every write that touches more than one table or file either completes or leaves nothing behind.
- Every user-supplied value is validated where it enters (schema, types, bounds).
- Every changed function's callers still get what they expect.
<!-- add this repo's own, e.g. "Money is integer cents, never floats." -->

## Evidence
Every claim about behavior cites `file:line` and shows how to see it (input → wrong result). A finding without that is dropped, not reported.
