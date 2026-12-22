---
name: deliver
description: Use when Kim runs /deliver on a folder or ticket, or when /feature or /fix hand over their tickets. Builds every open ticket check-first, proves it, commits it as Kim, then closes with review, notes and one report.
allowed-tools: Bash Edit Write MultiEdit NotebookEdit Read Glob Grep Agent Skill CronCreate CronList CronDelete
---

# Deliver

You orchestrate; workers build. Check first (red), build, prove it on the real app (green), gate it on the written criteria, commit it as Kim. A mistake made twice becomes a check.

**Unattended, one turn.** `allowed-tools` pre-approves your tools for this turn only, so never end the turn to wait: run every agent and command in the foreground and go straight on.
The Stop hook sends you back while `run next` still names a ticket; a message from Kim that is not a resume pauses it.
Kim ends the run (stop, cancel): `node .claude/kit/kit.mjs run stop`, then answer him. Everything you need is in files; after a compaction, run `node .claude/kit/kit.mjs run status` and carry on from **The run**.

**Arguments:** a folder (`.scratch/<feature>/`, a slice `.scratch/<feature>--NN-<slug>/`, `.scratch/fixes/<date>-<slug>/`) or a ticket in one (use its folder), then any of:
- `quiet`: how /feature and /fix call it. No chat lines; the report goes only to `<folder>/report.md`.
- `normal`: one ticket at a time even in swarm mode (`run next` without `--batch`).

A folder with `map.md` or `slices.md` holds slices, not build tickets: build each slice folder in order, or tell Kim `/feature continue <feature>`.

## The run (this list is the whole job)

1. Commit uncommitted files under the folder (`plan: <feature> spec and tickets`).
2. `node .claude/kit/kit.mjs run start <folder>`. Refused (smoke check red): write the report with the reason and stop. `resumed`: run `node .claude/kit/kit.mjs run resume` and do what it prints first.
3. Once per run: read CLAUDE.md, `.claude/memory/health.md`, `.claude/memory/codemap.md`, the spec, and the notes for the areas it touches.
   A web app or runnable binary with no `.claude/skills/verify-*/`: follow `.claude/skills/create-verification-skill/SKILL.md` now. It cannot start here: plain checks, and say so in the report.
4. Loop on `node .claude/kit/kit.mjs run next`:
   - ticket lines: **Per ticket** below. Swarm mode (`run status` says `mode swarm`): read `.claude/skills/deliver/swarm.md` first.
   - `WAIT-WEEKLY <cron>`: quiet: end with only `deliver: wait-weekly <cron>` (the caller makes the job). Otherwise one one-shot CronCreate at that schedule with the prompt `/deliver <folder>` and no other words, one line to Kim, end the turn.
   - `FINISH <step> …`: go to 5.
5. **Finish:** read `.claude/skills/deliver/finish.md` and do the step `run next` names; after it (done or skipped) `node .claude/kit/kit.mjs run finish <step>`, then `run next` again until it prints `DONE` or `BLOCKED`. Never skip the finish, even for one ticket.

Switches: `.claude/kit.json`, else `.claude/kit/defaults.json`: `stages.mutation` (feature, ticket, off), `stages.doubt` (on, off), `stages.review` (feature, ticket, off), `loops`.
Anything broken that you work around or that blocks a ticket (a missing file, a service that does not answer, a guard block the job needed past, a worker's `Problems:` line) goes as one line in `<folder>/problems.md`. Never a secret value.

## Per ticket

1. **Read** the ticket and list the files it will likely touch (codemap first, quick look only).
2. **Route**, one line (`03 Export CSV → worker (UI, 3 files)`):
   - `worker` (Sonnet): normal features, UI, tests, a fix with a known cause, mechanical changes.
   - `worker-deep` (Opus, high effort): risky (auth, permissions or RLS, personal data, payments, migrations, secrets), 6+ files, across modules, or after an **unexpected** failure on `worker`. A failure the findings explain stays on the same worker.
   - yourself: only `Verify by: none` work (docs, config) in one or two files.
   - A `## Learned rules` line in CLAUDE.md that says where a ticket type starts wins.
3. **Check first (red).** You write it; the builder never does. The `Verify by:` line names it (no line: derive one from the criteria and add it):
   - UI: a Playwright spec `e2e/<feature>/<NN>-<slug>.spec.ts`, by roles and labels, fake data, the dev test account. Learn the screen from its code; at most one probe run of the live page (`--timeout 15000`). With `verify-<app>`, assert the side effect too (the row, the file).
   - API or server action: a test or a small script under `e2e/checks/`. CLI: run the real binary in a temp dir; check stdout, stderr, exit code, files. Logic: a unit test at the public seam.
   - One test per criterion, titled with it. Run it (UI: `node .claude/kit/kit.mjs check --e2e <spec>`): it must fail on the missing behavior, not on a selector, a login or a server that is down. Already green proves nothing: rewrite it.
   - `node .claude/kit/kit.mjs run red <NN> --check <file>` locks its hash.
4. **Build:** dispatch the worker in the foreground:
   ```
   JOB: build ticket <path>   Title: <title>
   What to build: <from the ticket>
   Acceptance criteria: <verbatim>
   Verify file: <path or command> (make it pass; never edit it)
   Spec: <folder>/spec.md   Likely files: <list>
   Area notes: <Debt or health.md lines for the area, or none>
   Docs: <framework and version it leans on, or none>
   Retry only - fix ONLY these findings: <list>
   ```
   Never run checks while a worker builds. No `STATUS:` line, or a reply marked partial, is a failed round. A worker stopped by a usage limit: `node .claude/kit/kit.mjs run fail <NN> --rate-limit`, then build it again.
5. **Green:** the same check passes, then `node .claude/kit/kit.mjs check --fast`, then for anything a user touches one drive of `verify-<app>` with evidence in `.trash/evidence/<NN>/`. Long output goes to `Explore`.
   - `node .claude/kit/kit.mjs run green <NN>`. It refuses when the check file changed: a weakened check is a BLOCKER.
   - The check itself proves wrong: fix it, run it red on the old code (`git stash push -- <source files>`), `run red <NN> --check <file>` again, `git stash pop`, then green. Say so in the report.
   - A test that fails, then passes alone on a rerun with no code change, is flaky: add `flaky: <file>` as a High Debt item. Never call a run green "apart from the flaky ones".
   - `stages.mutation` = ticket: `node .claude/kit/kit.mjs mutate`, then the kill round of finish.md step 1 for this ticket. Skip it for `Verify by: none`.
6. **Ticket gate** (you, no agents): the uncommitted change against the written criteria. Each BLOCKER or MAJOR gets a kebab-case tag.
   - MAJOR `untested-denial`: a risky ticket without a test proving each protected action is denied.
   - MAJOR `silenced-check`: a `NOTE floor` line from check, unless the cause is outside the code (a library's types, generated code). Then add `Floor-exception: <rule> <path> - <reason>` to the commit message.
   - MAJOR: a worker `UNVERIFIED:` item in auth, data or payments code that you could not confirm in the official docs.
   - MINOR `too-big` (a diff over about 500 lines), `loose-assertion` (asserts only "no error" where a value is known).
   - `stages.review` = ticket: follow kit-review on `HEAD` here; its Importants are fix rounds.
7. **Doubt** (`stages.doubt` on; risky tickets, `worker-deep` tickets, any Floor-exception): dispatch `doubter` with the CHANGE (`git diff HEAD -- <files>`) and the CONTRACT (the criteria verbatim, plus the REVIEW.md and stack rules that apply). Never the worker's report or your findings.
   Sort each finding: actionable (a fix round, then doubt again), contract misread (drop it; sharpen the ticket's wording), trade-off (name it in the report), noise (drop it). At most `loops.doubtCycles` cycles.
8. **Fix round:** findings or a red check: `node .claude/kit/kit.mjs run fail <NN> --why "<tags>"`, then dispatch again with only the findings. When it prints BLOCKED: put its files back as it says, then `run next`.
9. **Commit:** `node .claude/kit/kit.mjs run done <NN> --verified "<check> PASS · fast PASS · mutation <before→after (engine) or n/a> · evidence <path or n/a>"`.
   Then `git add` the code, the check file and the ticket file by path, and `git commit -m "<NN>: <title>"` (plus agreed `Floor-exception:` lines). A hook failure is a fix round (`run fail <NN> --why "<hook>"`); never answer the floor guard with a line the gate did not agree to.
10. **Log:** `node .claude/kit/kit.mjs run log <NN> --type <chore|normal|risky> --tiers "<start>><end worker>" --tags "<tags or ->" --doubt "<n or skip>" --mutation "<before→after% engine or skip>"`.

