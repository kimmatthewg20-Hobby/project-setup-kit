---
name: mutation-testing
description: Find the tests that only look like tests - Matt Pocock's mutation testing - mutate the lines a change touched (scripts/mutate.mjs - Stryker, cargo-mutants or the built-in engine), kill every survivor with a test that fails on it (never by changing the code), name equivalent mutants with a reason, rerun, and report the score per file before and after. Use inside /deliver once a ticket is green, for /mutation-testing on a branch or on files, or when Kim asks whether the tests really test anything.
allowed-tools: Bash Edit Write Read Glob Grep Agent
model: sonnet
effort: medium
---

# Mutation testing

Coverage says a line ran. Mutation says a test would notice if it changed. The script flips one small thing at a time on the changed lines (`<` to `<=`, `&&` to `||`, `true` to `false`, a dropped `!`) and runs the tests. A mutant the tests kill is fine. A mutant that **survives** is behavior no test pins down: an assertion is missing. Tests written by an agent pass easily and often check little, which is why this runs on every ticket with logic.

The score is information for the agent, not a gate (Matt Pocock's lesson: an agent took one file's changed lines from 55.56% to 100%). No CI job blocks on it, and no threshold fails a commit.

## 1. Run

| Scope | Command |
|---|---|
| One ticket in /deliver (uncommitted lines since HEAD) | `node scripts/mutate.mjs` |
| A feature or a branch | `node scripts/mutate.mjs --base <start commit or main>` |
| Old code Kim names (whole files, slower) | `node scripts/mutate.mjs <file>...` |
| What would run, without running it | add `--list` |

Read the printed lines; the full detail is in `.trash/mutation/report.json`. Note each file's score: that is **before**. The first lines say which engine ran: Stryker (JS/TS) and cargo-mutants (Rust) find more than the built-in engine, which only swaps operators. Say which one ran.

- **Exit 1:** the tests were red before mutating, or an engine failed. This is not a mutation finding. Red tests are a normal fix round; an engine error goes in the report as it is. Never skip it silently.
- **`nothing to mutate`:** the change has no source lines (tests, docs, config). Say `mutation: n/a` and stop.
- **Unviable** mutants (they did not compile) are left out of the score. Nothing to do.

## 2. Kill the survivors

For each `SURVIVED` and `NOCOVER` line:

1. Read the line and the mutant. Write down in one sentence which behavior would change if the mutant shipped.
2. **Equivalent mutant** (no input can tell the two apart: a log or error text nobody reads, a check whose equal case cannot happen, an order that does not matter): write no test. Name it: `equivalent: <file:line> <mutant> - <why no input tells them apart>`. When unsure, it is not equivalent: write the test.
3. **NOCOVER on a line only an end-to-end check reaches** (a screen, request wiring): name that spec (`covered by e2e/<spec>`) instead of adding a unit test. A `SURVIVED` mutant on such a line still gets a test.
4. **Everything else:** one test at the public seam, the same seam the ticket's tests use (CLAUDE.md `## How code is written`: behavior, not internals). It passes on the real code and fails on the mutant:
   - `<` to `<=`, `>` to `>=`: the boundary value itself (exactly 10 when the rule is "10 or more").
   - `&&` to `||`, `and` to `or`: a case where only one side holds.
   - `!` or `not` removed: the negative case.
   - `+` to `-`, `*` to `/`: a value where the results differ (not 0, not 1).
   - `true` to `false`, a replaced return value: assert the exact value, not only "truthy" or "no error".
   - `NOCOVER`: no test runs the line at all; that first test is the gap.
5. **Never change the code under test** to kill a mutant: no rewritten condition, no moved code, no deleted line. The source files must be byte for byte what they were before this step. If the mutant shows the code is wrong or dead (a condition that can never be false), that is a finding for the review and the Debt list, not something to fix here.
6. **Never weaken anything** to raise the score: no deleted or skipped tests, no `.claude/kit.json` `mutation.exclude` entry to drop a file. Only generated code is excluded, and only with Kim.

## 3. Rerun and report

Run the same command again. Every new test must pass (`node scripts/check.mjs --fast`) and every targeted mutant must now be killed. At most two kill rounds; whatever survives after that is listed with its reason, never hidden.

One line per file:
`mutation: <file> <before>% -> <after>% (<engine>; +<n> tests; equivalent <m>: <reasons>; left <k>: <why>)`

## Inside /deliver

/deliver's verify step runs this after the ticket is green. The kill round goes to the ticket's own worker tier, with the survivors and the rules above; the orchestrator hashes the source files before the round and checks them after. Review treats a survivor left without a reason as a MAJOR (`weak-test`), and a changed source file as a BLOCKER (`bent-code-for-mutant`).

## On its own (`/mutation-testing [files | --base <ref>]`)

No argument means the uncommitted changes, or `--base main` when there are none. Run, kill, rerun, then commit only the test files as Kim: `git add <test files>`, `git commit -m "test: kill mutants in <area>"` (normal hooks; no AI lines). Never push. End with the per-file lines and the equivalents.

## Cost

Stryker and cargo-mutants only rerun the tests that cover each mutant. The built-in engine reruns the whole test step for each mutant, so it stops at 60 (`--max`, or `.claude/kit.json` `"mutation": {"max": 60}`) and a slow suite can name a faster command (`"mutation": {"test": "<command>"}`). A run is scoped to changed lines, which keeps it small; a whole-repo run is for Kim to ask for.
