# <App name>
<One line: what it does.> Users: <who uses it, and how many>. <Sensitive data note, e.g. "beneficiary records: personal data, fake data only in code and tests".>
Stack (do not change without asking): <framework> · <language> · <database> · <UI kit> · <hosting>

## Commands
dev: <cmd> · checks: node .claude/kit/kit.mjs check (--fast, --e2e) · test: <cmd> · build: <cmd>
<!-- Any command a new agent could not guess: seed, local database, codegen. -->

## Words
GLOSSARY.md holds the domain words: use them exactly in code, tests and UI. Decisions: docs/adr/.
<!-- Or list the 3-10 words an agent gets wrong, e.g. "beneficiary, never client". -->

## Never touch
- Production data and services: local database only; schema changes are migration files that CI applies after Kim's "I authorize". Always / Ask first / Never: `.claude/rules/kit.md`.
<!-- Files, folders and settings no agent may change, e.g. "src/legacy/ (frozen)", "the payroll formula in src/pay/rates.ts". -->

## Learned rules
<!-- One line per rule: the rule, then what enforces it, e.g. `Read data through queries.ts (learned/no-raw-from).` A mistake made twice gets a check; prose only for a judgment call no check can catch. Kim may delete any. -->

## Agent skills
<!-- Written by setup-matt-pocock-skills: issue tracker, triage labels, domain docs. -->
