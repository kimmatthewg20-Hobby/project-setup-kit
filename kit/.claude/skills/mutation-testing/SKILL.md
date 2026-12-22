---
name: mutation-testing
description: Use when /deliver's mutation step finds survivors, for /mutation-testing on a branch or files, or when Kim asks whether the tests really test anything. Kills surviving mutants with tests, never by changing code.
allowed-tools: Bash Edit Write Read Glob Grep Agent
---

# Mutation testing

Coverage says a line ran; mutation says a test would notice if it changed. `node .claude/kit/kit.mjs mutate` flips one small thing at a time on the changed lines and runs the tests. A **survivor** is behavior no test pins down. The score is information, not a gate.

## 1. Run

`node .claude/kit/kit.mjs mutate` (uncommitted lines since HEAD), `--base <ref>` (a feature or branch), `<file>...` (whole files, slower), `--list` (what would run). Details in `.trash/mutation/report.json`.
Note each file's score (before) and which engine ran: Stryker and cargo-mutants find more than the built-in one.
- Exit 1: tests red before mutating, or an engine failed. Not a mutation finding: a fix round, or report it as it is.
- `nothing to mutate`: no source lines changed. `mutation: n/a`, stop.

## 2. Kill the survivors

For each `SURVIVED` and `NOCOVER` line:
1. Say in one sentence which behavior would change if the mutant shipped.
2. **Equivalent** (no input tells them apart): no test; `equivalent: <file:line> <mutant> - <why>`. Unsure means not equivalent.
3. **NOCOVER on a line only an e2e check reaches:** `covered by e2e/<spec>`. A SURVIVED one there still gets a test.
4. **Everything else:** one test at the public seam that passes on the real code and fails on the mutant: the boundary value itself for `<`/`<=`; one side true for `&&`/`||`; the negative case for a dropped `!`; values that differ for `+`/`-`; the exact value for a replaced return.
5. **Never change the code under test.** Source files stay byte for byte as they were. A mutant that shows wrong or dead code is a finding for the review and the Debt list.
6. **Never weaken anything:** no deleted or skipped tests, no `mutation.exclude` entry (generated code only, with Kim).

## 3. Rerun and report

Run the same command again; new tests pass (`check --fast`) and the targeted mutants die. At most two kill rounds; what survives is listed with its reason. One line per file:
`mutation: <file> <before>% -> <after>% (<engine>; +<n> tests; equivalent <m>: <reasons>; left <k>: <why>)`

On its own (`/mutation-testing [files | --base <ref>]`, default the uncommitted change, else `--base main`): run, kill, rerun, then commit only the tests: `git commit -m "test: kill mutants in <area>"`.
