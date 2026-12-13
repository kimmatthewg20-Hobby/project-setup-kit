# Update notes for repos on older kits

`/project-setup update` reads `.claude/kit.json` `"version"` (missing = v5.3 or older) and applies every section newer than that version, oldest first. Steps refer to the Setup and Update steps in `SKILL.md`; KIT is the kit folder.

## v5 clean-up (does the v4 one too)

   - Build mode: `update swarm` / `update normal` sets it; no `.claude/kit.json` yet: ask the Setup step 3b question. Add `.claude/worktrees/` to the `.gitignore` block.
   - The proof gate is gone: delete the `node scripts/proof-gate.mjs "$1"` line from `.husky/commit-msg` and the `node scripts/quality-ratchet.mjs` line from `.husky/pre-commit`, then `node scripts/trash.mjs scripts/prove.mjs scripts/proof-gate.mjs`. Old `## Proof` blocks and `→ proof:` notes in tickets stay; they do no harm.
   - Write the new kit files (`feature` skill, `swarm.mjs`, the new `deliver`, `verify-ticket` and KIT-GUIDE) and re-run `node .claude/tools/apply-models.mjs` (it also drops an old `worker-sonnet-high`; step 12 checks the skill count).
   - Matt skills `wait-what` or `writing-for-agents` missing: Setup step 7 with just those names. `lighthouserc.json` or a CI `performance` job the kit wrote: delete them (ask if Kim changed them).
   - CLAUDE.md: replace the kit-owned sections with the template's (`## How code is written`, `## Safety`, `## Shell commands`, `## Git`, `## Router`, `## Planning cares about the long term`, `## How we work`) and the ratchet part of `## Commands`; keep Kim's Stack, Commands, Structure, Rules, Learned rules and Domain words. An older kit line that says the ratchet may only improve or must never be weakened is kit text, not Kim's rule: replace it with `Never weaken lint, typecheck, tests or learned checks to get green; the ratchet reports the trend.` (Kim chose a report-only ratchet in v5; do not keep it blocking).
   - Check finds other authors or AI lines in history: point Kim to section 11 of the kit guide.

## v5.2 additions (Addy Osmani's ideas, copied, no plugin)

   - Write the `fix`, `report` and `webperf` skills, the `doubter` agent, the new `deliver`, `feature`, `worker-body.md`, `check.mjs` and KIT-GUIDE, then re-run `node .claude/tools/apply-models.mjs` (must print `models set on 26 skills`; workers now get WebFetch and WebSearch for the docs rule).
   - `.husky/commit-msg`: add `node scripts/floor-guard.mjs "$1"` after the commit-identity line (Setup step 13). Only new lines are checked, so existing suppressions never block; tell Kim in one line that a commit silencing a check now needs a `Floor-exception:` line.
   - Settings (step 19, last): the SessionEnd hook and `statusLine` from the template (Kim's own user status line: tell him the kit's one replaces it in this repo).
   - `.claude/kit.json`: add the `usageGuard` defaults from Setup step 3b if missing (keep `swarm` and `maxAgents`).
   - CLAUDE.md: replace the kit-owned sections with the template's again (Router has the `fix` row, `## How code is written` the docs and no-silencing lines, Planning the ticket size).

## v5.3 additions (any stack)

   - **`/ship` is now `/deliver`.** Anthropic added its own `/ship` to Claude Code (Claude Ship, November 2026: it pushes, opens a pull request, reviews and approves it). Built-in commands win a name clash, so the kit's ticket builder is renamed: write `.claude/skills/deliver/`, then `node scripts/trash.mjs .claude/skills/ship`, re-run `node .claude/tools/apply-models.mjs` (still 26 skills), and replace `/ship` with `/deliver` in CLAUDE.md and in `docs/agents/notes.md`. Tell Kim in one line: type `/deliver`, never `/ship`, in kit repos (Anthropic's `/ship` would try a push and a PR; the guard blocks both without "I authorize", and PRs always).
   - Write the new `check.mjs`, `quality-ratchet.mjs`, `floor-guard.mjs`, `guard.js`, `session.js`, `test-hooks.mjs`, `deliver`, `verify-ticket`, `create-verification-skill` and KIT-GUIDE; `node .claude/tools/test-hooks.mjs` must pass.
   - Setup step 3c: `node scripts/check.mjs --list`, then fill `.claude/kit.json` `checks` for anything it misses. A repo whose old `check.mjs` found nothing to run (a Rust, Python or Go repo) was passing with no checks at all: tell Kim in one line, run the full check, and put anything red on the Debt list as High (with `--skip` in pre-push until green, as in Setup step 13).
   - CI: an existing `ci.yml` with a job-level `if: ${{ hashFiles(...) }}` (older templates put one on the e2e job): GitHub does not offer hashFiles at job level, so the workflow fails to load. Remove that line and delete the jobs for stacks the repo lacks (Setup step 15). Say in one line if Kim's CI was broken by it.
   - Rust repos: Setup step 4 (`target/`), step 13 (`.githooks/` if there is no Husky), step 14 (CLI end-to-end tests), step 15 (the `rust` CI job). `node scripts/quality-ratchet.mjs --report` shows the new Rust numbers; the next tightening records them, nothing is reset.
   - Settings (step 19, last): add the new `permissions.allow` entries and sandbox domains and paths from the templates (merge, keep Kim's).
   - CLAUDE.md: replace `## How code is written` with the template's again (silencing line names `#[allow]` and `#[ignore]`); for a non-web repo, rewrite `## Structure` and `## Rules` for its stack (Setup step 6).

## v6.0 (split kit, installed by clone)

   - Kit files now come from `KIT/files/kit/` through `node KIT/tools/install.mjs .` (Update step 3); it also writes `"version"` into `.claude/kit.json`.
   - Settings (step 19, last): merge the new `settings.local.json` `excludedCommands` entry `git -C <KIT> pull --ff-only` with KIT's absolute path (Mac only), so Step 0's pull can use Kim's GitHub login outside the sandbox.
   - `session.js` now says at session start when this repo's kit is behind the installed one; nothing to do.
   - Tell Kim in one line, once: the kit now lives in `~/.claude/skills/project-setup` (a clone); the old account copy in claude.ai Settings → Skills can be deleted.

## v6.1 (hooks find Node, guard fails closed)

   - `node KIT/tools/install.mjs .` adds `.claude/hooks/run.sh` (the hook launcher).
   - Settings (step 19, last): in `.claude/settings.json`, every kit hook command (`statusLine`, `SessionStart`, `SessionEnd`, `UserPromptSubmit`, `PreToolUse`) changes from `node "$CLAUDE_PROJECT_DIR/.claude/hooks/<hook>.js"` to `sh "$CLAUDE_PROJECT_DIR/.claude/hooks/run.sh" <hook>.js` (keep `--end` and the guard's `|| exit 2`), as in `KIT/files/merge/settings.json`. Leave Kim's own hooks alone.
   - Why, in one line to Kim: Claude Code can start hooks without Node on the PATH (nvm, fnm, Volta, an app opened from the Dock); the launcher finds Node anyway, and with no Node at all the guard blocks every tool and says how to fix it.

## v6.2 additions (autogrill, installs without asking, which app)

   - Step 3's install writes the new and changed kit files: `guard.js`, `prompt.js`, `session.js`, `swarm.mjs`, `dep-check.mjs`, `install-tool.mjs`, `feature`, `deliver`, `worker-body.md`, `test-hooks.mjs` and KIT-GUIDE. Re-run `node .claude/tools/apply-models.mjs` (the worker brief changed); `node .claude/tools/test-hooks.mjs` must pass.
   - `.husky/pre-commit` (or `.githooks/pre-commit`): add `node scripts/dep-check.mjs --staged` as the last line (Setup step 13).
   - `.claude/kit.json`: add `"autogrill": {"maxSlices": 6, "maxTickets": 40}` and `"install": {"brewTaps": [], "allowPackages": []}` if missing (keep everything else).
   - Settings (step 19, last): the new `permissions.allow` entries from the template; on the Mac, the new `excludedCommands` and the Homebrew cache path in `settings.local.json` (merge, keep Kim's).
   - CLAUDE.md: replace the kit-owned `## Shell commands`, `## Router` and `## How we work` sections with the template's (installs bullet, autogrill row).
   - **Wayfinder maps from older kits:** for each `.scratch/<feature>/map.md`, its `issues/` are decision tickets (Matt Pocock's wayfinder), which older kits could hand to /deliver as if they were build tickets. List each map to Kim with its open decision tickets and say `/feature continue <feature>` (or `autogrill continue <feature>`) picks it up: the build now goes to slice folders (`.scratch/<feature>--NN-<slug>/`, tracked in `slices.md`). Build tickets that ended up in a map's `issues/` (a file with acceptance criteria and no `Type:` line): `git mv` them into `.scratch/<feature>--01-<slug>/issues/` and write `slices.md` with that row. Never undo commits.
   - Tell Kim in three lines: `autogrill: <ideas>` answers the grill itself and builds in swarm mode (risky picks listed under CHECK THESE CHOICES, undo tag in the summary, never pushes); packages and tools now install without asking, from official sources only, new packages checked first (sudo and other sources stay his); start a new session (hooks load at start).

## v6.3 additions (mutation testing, Matt Pocock)

   - Step 3's install writes `scripts/mutate.mjs` (new), the `mutation-testing` skill (new), and the changed `guard.js` (protects `mutate.mjs`), `verify-ticket`, `deliver`, `worker-body.md`, `report.mjs`, `test-hooks.mjs` and KIT-GUIDE. Re-run `node .claude/tools/apply-models.mjs` (must print `models set on 27 skills`; the worker brief changed); `node .claude/tools/test-hooks.mjs` must pass (it also runs `mutate.mjs` in a scratch repo).
   - Setup step 14b: install the mutation engine for the stack (Stryker and its runner plugin in a JS/TS repo, cargo-mutants in a Rust repo; nothing for Python, Go, Kotlin or Java: an Android/Gradle repo gets `"mutation": {"max": 20}` in `.claude/kit.json`, since each mutant is a Gradle test run) and run the proof line. Setup step 4: add `reports/mutation/` and `.stryker-tmp/` to the normal ignores in a JS/TS repo.
   - CLAUDE.md: replace `## How code is written` and `## Shell commands` with the template's (the mutation line and the `mutate.mjs` command).
   - Cloud environment with a Rust repo: tell Kim the setup script can add `cargo install cargo-mutants --locked` (Setup step 17).
   - Nothing to migrate: runs.log lines get a `mutation` column from now on; older lines stay as they are.
   - Tell Kim in two lines: every ticket with logic is now mutation-tested on the lines it changed, and the tests missing a bug get a new test (score in the end report and `/report`; never a gate; `"mutation": {"off": true}` in `.claude/kit.json` turns it off); `/mutation-testing --base main` or `/mutation-testing <files>` hardens existing code.

## v6.4 additions (automate or plan only, after the grill)

   - Step 3's install writes the changed `feature` skill (the build question after the grill, automate and plan-only modes, quiet runs with one final report, slices with no map, mode kept in the plan), `fix` (the same question after the diagnosis), `deliver` (`quiet` writes the end report to the folder's `report.md`; a `slices.md` with no `map.md` is built through its slice folders) and KIT-GUIDE. Re-run `node .claude/tools/apply-models.mjs` (still `models set on 27 skills`); `node .claude/tools/test-hooks.mjs` must pass (no hook changed).
   - `.claude/kit.json`: add `"feature": {"afterGrill": "ask"}` and `"fix": {"afterDiagnosis": "ask"}` if missing (keep everything else).
   - CLAUDE.md: replace the kit-owned `## Router` and `## How we work` sections with the template's (the feature row and flow line now name the build question).
   - **Maps and slices from older kits:** a `slices.md` header with `Autogrill: yes` means `Mode: autogrill`, `Autogrill: no` means `Mode: plan` (the old one-slice-per-run behaviour). Rewrite the header line to the new form (`Map: map.md · Mode: <...> · Start tag: <...>`) and commit it as `plan: <feature> slices`. Nothing else moves.
   - Tell Kim in two lines: after the grill (and after /fix's diagnosis) the kit now asks once: automate (spec, tickets, any map questions answered by Claude one at a time, /deliver on every ticket and slice with no stop, nothing in the chat until one final report, undo tag, risky picks listed) or plan only (spec and tickets committed, he runs /deliver); `/feature <idea> auto` or `plan` skips the question, and `"feature": {"afterGrill": "auto"}` in `.claude/kit.json` makes it the default.

## v6.5 additions (until done)

   - Step 3's install writes the changed `swarm.mjs` (new `budget` command), `feature` (Automate until done: no run cap, budget before each ticket and slice, a clean pause near the plan limit, an hourly resume job), `deliver` (`until-done`: the budget before each ticket or batch, paused reports, a ticket cut off by a usage limit stashed and rebuilt), `test-hooks.mjs` and KIT-GUIDE. `node .claude/tools/test-hooks.mjs` must pass (it now runs `swarm.mjs budget`).
   - `.claude/kit.json`: add `"untilDone": {"stopAt5h": 95, "stopAt7d": 90}` if missing (keep everything else).
   - CLAUDE.md: replace the kit-owned `## How we work` section with the template's (the until-done line).
   - Nothing to migrate: plans without `Until done:` are not until done.
   - Tell Kim in two lines: after the grill there is a third answer, Automate until done (or `until done` at the end of `/feature` or `autogrill:`): no run cap, it pauses cleanly at 95% of the 5-hour or 90% of the weekly limit and resumes by itself after the reset while the session stays open; the status line must run for it to see usage (in the desktop app and cloud it runs to the hard limit, then resumes).

## v6.6 additions (unhobbling pass)

From Anthropic's "Unhobbling agent harnesses" (Dec 2026) and the `/claude-api prompt-audit` and `harness-audit` run on this kit (`docs/audits/2026-12-v6.6-audit.md`).

   - Step 3's install writes the changed `deliver` (one code review of the finished feature instead of one per ticket; each ticket gets a gate on its written criteria and, when risky, the doubt review as before; `<folder>/start-commit` pins the review range across pauses; a `problems.md` log in quiet and until-done runs), `feature` (the final report lists `problems.md`), `worker-body.md` (comments match the code around them; no line cap on the reply; a `Problems:` line), `guard.js` (the .env messages say what to do when nobody is there to ask), KIT-GUIDE and `test-hooks.mjs`. Then re-run `node .claude/tools/apply-models.mjs` so the five worker tiers get the new brief. `node .claude/tools/test-hooks.mjs` must pass.
   - `.claude/kit.json`: nothing to add. `"review": {"per": "ticket"}` brings back the per-ticket review for a repo that wants it.
   - CLAUDE.md: replace `## How code is written` (the comments line) and `## How we work` (line 3) with the template's.
   - Nothing to migrate. A folder half built under an older kit gets its feature review from the first ticket this kit builds (no `start-commit` file yet); say so if it matters.
   - Tell Kim in two lines: /deliver now reviews the whole feature once at the end instead of every ticket (risky tickets keep the doubt review); each run's `runs.log` lets him compare rounds and blocked tickets with older features, and `"review": {"per": "ticket"}` in `.claude/kit.json` switches back.

## v6.7 additions (until done that stops in time and resumes once)

Why: an until-done run (MAP V-1, Dec 10) built blind ("usage unknown": the status line had gone quiet while workers ran), was cut off mid-ticket by the 5-hour and then the weekly limit, and its hourly resume job fired into the limit again and again (a recurring job cannot even be cancelled while the limit blocks Claude).

   - Step 3's install writes the changed `swarm.mjs` (`budget`: stops at 85% of the 5-hour limit, or when the next ticket would not fit, from what the last tickets cost (`.claude/state/budget.json`); waits for the weekly reset when the weekly limit binds; prints the one-shot resume time (`resume-at:`, `safety-net:`, `safety-net-weekly:`); stale numbers in the CLI stop and check again in 30 minutes; new `checkpoint`, `checkpoints` and `checkpoint-drop` commands), `statusline.js` (comment only), `feature` (one-shot resume jobs instead of the hourly watchdog), `deliver` (checkpoints at each ticket step; a ticket cut off mid-build is finished from its checkpoint), KIT-GUIDE and `test-hooks.mjs`. `node .claude/tools/test-hooks.mjs` must pass.
   - Settings (step 19): add `"refreshInterval": 60` to the kit's `statusLine` in `.claude/settings.json`, as in `KIT/files/merge/settings.json` (keep its command).
   - `.claude/kit.json`: `untilDone.stopAt5h` 95 (the old default) becomes 85; any other value is Kim's own pick, keep it. Add `"weeklyNetAt": 75` to `untilDone` if missing.
   - CLAUDE.md: replace the kit-owned `## How we work` section with the template's (the until-done line).
   - Running until-done runs: an hourly job from an older kit (`CronList`, prompt `/feature continue <feature>` or `/deliver <folder> until done`) is replaced at the run's next budget check (Until done step 4). Nothing else to migrate; a ticket cut off before this update has no checkpoint, so it is stashed and rebuilt as before.
   - Tell Kim in two lines: until done now stops before the limit (85% of the 5-hour, or when the next ticket would not fit) and resumes once, a few minutes after the reset of the limit that stopped it (the weekly reset when that is the one), instead of trying every hour; every ticket step is saved as a checkpoint, so a ticket a limit cuts off is finished, not redone. It sees usage only where the status line runs (the CLI); in the desktop app it still runs to the hard limit and resumes hourly.

## v6.8 additions (bug-hunt review, built-in /code-review freed, REVIEW.md)

Why: the feature review checked standards and spec but never hunted bugs, sent its findings to fix rounds unverified, and the Matt skill it used was named `code-review`, so in kit repos it hid Claude Code's built-in `/code-review` (a project skill wins a name clash). Compared against Anthropic's Code Review docs (Dec 2026).

   - Step 3's install writes the new `kit-review` skill, the changed `deliver` (step 0 of "After the last ticket" runs kit-review; red tests for Important findings; Nit and Pre-existing to the Debt list; new runs.log review line), `doubter` (VERIFY jobs), `guard.js` (protects `REVIEW.md`), `apply-models.mjs` (`kit-review` in place of `code-review`; still `models set on 27 skills`), `test-hooks.mjs` and KIT-GUIDE. `node .claude/tools/test-hooks.mjs` must pass.
   - Remove Matt's `code-review`: `node scripts/trash.mjs .claude/skills/code-review`, and delete the `code-review` entry from `skills-lock.json` so `npx skills update` does not bring it back. It is on the never-install list now. Then re-run `node .claude/tools/apply-models.mjs` (must print `models set on 27 skills`).
   - `REVIEW.md` at the repo root from `KIT/templates/REVIEW.md` (Setup step 10's bullet), before the settings step; an existing `REVIEW.md` is Kim's: keep it and add only missing sections. Commit it with the update.
   - CLAUDE.md: in the kit-owned `## Router`, the line after the table points at `.claude/skills/kit-review/SKILL.md`; in `## How we work`, line 3 names the bug-hunt review (as in the template).
   - Nothing to migrate. A feature half built under an older kit gets kit-review at its end; with no `REVIEW.md` at its start commit it runs on the defaults and says `REVIEW.md none`. Older runs.log review lines stay as they are.
   - Tell Kim in two lines: each finished feature now gets a bug-hunt review (finders in parallel, every Important finding verified with proof and turned into a red test before the fix), tuned by `REVIEW.md` at the repo root (protected: he edits it, or says "I authorize"); `/code-review` is Claude Code's own again (`/code-review high --fix` for a quick look), and `/kit-review <range>` runs the kit's review by hand.

## v6.9 additions (signed unlock, scripts checked, rule files protected)

Why: the Dec 2026 guardrail audit showed that every lock read either the command line or a file inside the repo. One `node` script (which ran without asking under `Bash(node *)`) could write the unlock file, and after that the guard let `git push` and edits to guard.js through and the push gate passed; a script that dropped `CLAUDECODE` was treated as Kim's own push. CLAUDE.md, the kit skills, the agents, `.claude/tools/`, the guide, CI and `skills-lock.json` could be changed with no unlock.

   - Step 3's install writes the new `.claude/hooks/unlock.js` and the changed `guard.js`, `prompt.js`, `push-gate.mjs`, `test-hooks.mjs`, `reflect` and KIT-GUIDE. `node .claude/tools/test-hooks.mjs` must pass (609 cases).
   - Unlocks move out of the repo: "I authorize" and `/project-setup` unlocks are now signed and kept in `~/.config/project-setup-kit/` (a random `unlock.key` the prompt hook creates by itself on the first unlock, and `auth/<repo>/<session>.json`). Nothing for Kim to set up. The prompt hook deletes the old `.claude/state/auth.json` and `.claude/state/auth/`; they unlock nothing now. The install switches the hooks in the middle of this run, and the old in-repo unlock stops counting at once: right after step 3, stop and ask Kim in one line to send `/project-setup update` again (his new message gets a signed unlock; the second run finds the kit files current and goes on from there).
   - Settings (step 19, last): in `permissions.allow`, replace `Bash(node *)` with the template's `Bash(node scripts/*)`, `Bash(node .claude/tools/*)`, `Bash(node .claude/skills/verify-*)`, `Bash(node -e *)` and `Bash(node --version)` (other `node` commands ask Kim). On the Mac, add `~/.config/project-setup-kit` to the sandbox `filesystem.denyRead` in `settings.local.json`, so Claude's own commands cannot read the key.
   - Newly protected (Kim edits them, says "I authorize", or runs `/project-setup`): the root `CLAUDE.md` outside its `## Learned rules` section (a rule line there is still added with the Edit tool), every kit skill in `.claude/skills/` (a web app's own `verify-<app>` skill stays writable), `.claude/agents/`, `.claude/tools/`, `.claude/output-styles/`, `.claude/KIT-GUIDE.md`, `skills-lock.json` and `.github/workflows/`. `.gitignore` stays editable, but the lines that keep `.env`, `.claude/settings.local.json`, `.claude/state/` and `.trash/` out of git cannot be removed or un-ignored. Protected paths are matched without case (`review.md` is `REVIEW.md` on a Mac).
   - The guard now also reads the code an interpreter runs (a heredoc fed to node, python or sh, a `-e`/`-c` string, a script file outside the kit's own locked scripts): it blocks code that writes a protected file, runs `git push` without "I authorize", touches `CLAUDECODE`, or touches the unlock key.
   - The push gate treats a push as Claude's when `CLAUDECODE=1` or `CLAUDE_CODE_ENTRYPOINT` is set or a Claude Code process is among its parents, and checks the signed unlock. Kim's pushes from his own terminal need nothing.
   - CLAUDE.md: in the kit-owned `## Safety`, add the template's new line (this file is protected except `## Learned rules`; `.gitignore` keeps the kit's lines).
   - /reflect: Kim's answer to apply a skill proposal is now "apply reflect, I authorize" (skills are protected).
   - Tell Kim in three lines: a script can no longer fake "I authorize" (the unlock is signed and lives outside the repo; on the Mac the sandbox keeps Claude's commands from reading its key; in a cloud session, which has no sandbox, a determined script could still read it, so GitHub rulesets are the backstop there); CLAUDE.md, the kit skills, agents and CI are protected like the hooks; a push from a terminal inside a Claude Code session counts as Claude's and needs "I authorize".
