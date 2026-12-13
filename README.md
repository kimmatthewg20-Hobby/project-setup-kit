# project-setup kit

Kim's Claude Code toolkit. One command gives a repo the whole way of working: Matt Pocock's grill, spec, tickets, test-first build and mutation testing; Lauren Tan's "proven on the real app" finish; Addy Osmani's guards (fresh-eyes doubt review, docs-checked framework code, floor guard against silenced checks). It works for any stack: TypeScript, Rust, Python and Go are detected by themselves, and anything else is named once in `.claude/kit.json`.

Kim is the only author on GitHub, there are no pull requests, and nothing is pushed without "I authorize".

> **Layout (v6).** A short `SKILL.md` (the steps), `files/kit/` (every kit file, copied exactly by `tools/install.mjs`), `files/merge/` (settings, CI and Playwright files merged with the repo's own), `templates/` (CLAUDE.md, health.md), `docs/update-notes.md` (clean-up for older kits) and `VERSION`. Installed by cloning this repo. Versions up to v5.3 were one long `SKILL.md` saved to the Claude account.

---

## The whole flow at a glance

```mermaid
flowchart TD
  A[Install the kit once per computer<br/>git clone into ~/.claude/skills/project-setup] --> B[Open a repo in Claude Code]
  B --> C{Repo has the kit?}
  C -- no --> D[/project-setup<br/>pick normal or swarm/]
  C -- yes, but behind --> E[/project-setup update/]
  C -- yes, current --> F[Start a NEW session]
  D --> F
  E --> F
  F --> G{What do you want?}
  G -- new feature --> H[/feature idea<br/>you answer the grill/]
  G -- new feature, hands-off --> AG[/autogrill: ideas<br/>Claude answers the grill, swarm build/]
  AG --> K
  G -- bug --> I[/fix what is broken/]
  G -- small change or question --> J[Just ask]
  H --> HQ{After the grill:<br/>automate or plan only?}
  HQ -- automate --> K[Claude decides spec, tickets,<br/>one run or slices, map questions]
  HQ -- plan only --> PO[spec + tickets committed<br/>you run /deliver when ready]
  PO --> L
  K --> L[/deliver builds every ticket<br/>check red, build, check green, commit as Kim;<br/>then one review of the whole feature/]
  I --> L
  J --> M[Done in the session, committed as Kim]
  L --> N[End report + TEST IT YOURSELF list]
  M --> N
  N --> O[You test the list]
  O --> P["push it, I authorize"]
  P --> Q[Pre-push checks, then push to main, CI re-checks]
```

---

## 1. Install the kit (once per computer)

### Option A: clone from GitHub (recommended)

The full folder (`SKILL.md`, `files/`, `docs/`) arrives exactly as tested.

**Mac**
```bash
git clone https://github.com/kimmatthewg20-Hobby/project-setup-kit ~/.claude/skills/project-setup
```

**Windows (PowerShell)**
```powershell
git clone https://github.com/kimmatthewg20-Hobby/project-setup-kit "$env:USERPROFILE\.claude\skills\project-setup"
```

The repo is private, so the clone uses your GitHub login on that computer (the same one your other repos use).

Then, in any repo, type `/project-setup check`. If it answers, the install works.

**After it works:** delete the old account copy in claude.ai Settings → Skills (`project-setup`). Otherwise two versions exist (`/project-setup` and `/anthropic-skills:project-setup`) and drift apart.

### Option B: zip upload to your Claude account (optional, cloud only)

Only if you ever want to run setup inside a cloud session. Download the repo as a zip (GitHub → Code → Download ZIP) and upload it in claude.ai Settings → Skills. Not needed for normal use: every repo already carries its own kit, so cloud sessions can `/feature`, `/fix` and `/deliver` without it. A zip copy does not update itself; re-upload it for each new kit version. Test once that the extra folders arrive before relying on it.

### Option C: nothing (cloud sessions)

Cloud sessions need no install. They clone your repo, and the repo holds the kit.

---

## 2. Keep the kit up to date

### The kit itself: automatic

Every `/project-setup` run starts by pulling this repo (`git pull --ff-only` in `~/.claude/skills/project-setup`). If `SKILL.md` changed, it re-reads it before doing anything. Offline or the pull fails: one line says so, and it continues on the version it has. It never merges or overwrites a hand-edited copy; it stops and tells you instead.

By hand, any time:
```bash
git -C ~/.claude/skills/project-setup pull
```

### Each repo: you choose when

A repo records its kit version in `.claude/kit.json`. When a session starts in a repo whose kit is older than the installed one, you see one line, for example: `Kit v6.0 here, v6.1 installed: run /project-setup update.` Nothing changes until you run it, so hooks and the guard never change in the middle of a `/deliver` run.

```text
/project-setup update            update this repo, keep its build mode
/project-setup update swarm      update and switch to swarm mode
/project-setup update normal     update and switch to normal mode
```

Update replaces the kit files with the installed version, refreshes Matt Pocock's skills (`npx skills update`, then re-applies the model settings), adds anything new (for example `.githooks/` in a Rust repo, the Rust CI job), and lists what it changed. Commit it as usual; push with "I authorize".

---

## 3. Set up a repo

Open the repo in Claude Code on your Mac and type one of:

| Command | What it does |
|---|---|
| `/project-setup` | Setup; asks once: normal or swarm |
| `/project-setup normal` | Setup, one ticket at a time (lighter on usage, recommended) |
| `/project-setup swarm` | Setup, up to 5 workers at once in their own worktrees (faster, uses plan usage up to 5× faster; drops to normal by itself when usage runs low) |
| `/project-setup check` | Read-only health check of this repo's kit |
| `/project-setup help` | The kit guide, checked against this repo |
| `/project-setup cloud-env` | Prints the environment block to paste into a cloud environment |

### What setup does

1. **Scan** (read-only): every stack (package.json, Cargo.toml or `src-tauri/`, pyproject, go.mod), what kind of app it is (web, CLI, desktop, library), existing scripts, old kits.
2. **Baseline:** runs your current checks. Anything red goes on the Debt list and is skipped in the hooks until green; it is never hidden.
3. **Identity:** you confirm the name and email every commit will carry.
4. **A few questions** (at most 5, one at a time): what the app is for, the stack if it cannot tell, sensitive data, words to use, anything Claude must never touch.
5. **Copies the kit files** exactly from `files/`: hooks, guard, scripts, sub-skills, CI, settings.
6. **Checks list:** `node scripts/check.mjs --list` shows what this repo runs. Anything missing is written into `.claude/kit.json` `checks`. A repo with nothing to check fails instead of passing.
7. **Proves the hooks:** 330+ hook tests must pass.
8. **Git hooks:** Husky in JS/TS repos, a plain `.githooks/` folder everywhere else.
9. **End-to-end checks** by app type: Playwright for web screens; a `tests/cli.rs` that runs the real binary for a Rust CLI; Playwright for a Tauri app's web part (the native window goes on your test list).
10. **One commit** as you. **Never pushed.**

Then: **start a new session** (agents, hooks and the status line load at session start).

### New repo vs existing repo

- **New repo:** create it (private), `git init`, open it in Claude Code, `/project-setup`. The default web stack is Next.js, TypeScript strict, Supabase, Tailwind with shadcn/ui, Zod and Vercel, unless you say otherwise (for Rust it asks: CLI, web server, Tauri desktop or library).
- **Existing repo:** commit or stash your own changes first, then `/project-setup`. Your CLAUDE.md content, learned rules and notes are kept.
- **Repo with an older kit:** `/project-setup update`. It also cleans up older layouts and the old `/ship` name.

### Cloud sessions (optional, once per repo)

`/project-setup cloud-env` prints a block for the cloud environment's variables (your git identity, dev database values, a fake test account; you type the secret values yourself, never in chat). Setup step 17 lists the network domains to allow (Playwright, crates.io, and so on). Start each cloud session on branch `main` with that environment. Only pushed work reaches the cloud.

---

## 4. Daily work

### A new feature

```text
/feature export the beneficiary list to CSV
```

1. **Grill:** Claude asks you questions until the feature is clear.
2. **One question:** *Automate the rest*, *Automate until done* or *Plan only*. This and the grill are the only parts that need you.
   - **Automate:** Claude writes the spec and tickets without stopping, goes straight on to `/deliver`, and writes nothing until **one final report** when the build is done (or stopped on something it cannot settle). It decides the shape of the build: one `/deliver` run, slices (bigger, but every question answered), or a wayfinder map first (open questions left). It answers the map's decision tickets itself, one at a time, each in a fresh context (risky picks take the safest option and are listed under **CHECK THESE CHOICES**), then builds every ticket and every slice. It tags the start (`auto/<feature>/<time>`) so you can undo the run.
   - **Automate until done:** the same with no run cap (normally 6 slices or 40 tickets). Before each ticket it checks your plan usage; at 85% of the 5-hour limit or 90% of the weekly one, or sooner when the next ticket would not fit, it finishes what is in flight, commits, tells you in one line when it resumes, and stops. One resume job picks it up by itself a few minutes after the reset (the weekly reset when the weekly limit stopped it), as long as the session stays open (otherwise type `/feature continue <feature>`). Works best in the CLI, where the status line shows plan usage. Thresholds: `.claude/kit.json` `untilDone`.
   - **Plan only:** the spec and tickets are written and committed, then it stops. You run `/deliver .scratch/<feature>/`. A map goes one decision per session with you, then one slice planned per run.
   - Skip the question: end the command with `auto`, `until done` or `plan`, or set `"feature": {"afterGrill": "auto"}` (or `"until-done"`) in `.claude/kit.json` (with "I authorize").
3. **Spec and tickets** are written in `.scratch/<feature>/` and committed. Big features get `slices.md` and one folder per slice (`.scratch/<feature>--01-<slug>/`), with a wayfinder map first when questions are open (`.scratch/<feature>/map.md`). `/feature continue <feature>` picks a map or slices up where they stopped, in the same mode.
4. **`/deliver`** (automate: starts by itself) runs every ticket:
   - writes the ticket's check first and runs it **red**;
   - builds it on the model the task needs (Sonnet low up to Fable);
   - runs the same check **green**, then all fast checks;
   - **mutation testing** on the lines it changed: small bugs are planted one at a time, and any the tests miss (survivors) get a new test, never a code change;
   - drives the real app (`verify-<app>`) for anything a user touches;
   - checks it against its written criteria, plus a fresh-eyes **doubt review** on risky tickets;
   - **commits as you**.
   Once every ticket is in, one **bug-hunt review of the whole feature** (`kit-review`): bug finders in parallel plus the Standards and Spec axes, a fresh-context check that keeps only findings with proof, a red test for each Important one; its fixes are committed as `review: …`, Nits and old bugs go on the Debt list. Its rules are `REVIEW.md` at the repo root.
5. **End report:** what was built, anything blocked, new dependencies, and a short **TEST IT YOURSELF** list.

### A feature without the interview (autogrill)

```text
autogrill: CSV export, admins only; dark mode
```

Claude answers the grill itself: your words first, then how the repo already does things, then the recommended answer. Risky questions (data, sign-in, payments, paid services, security) always get the safest option. It builds every feature one after another (and every slice of a big map) in swarm mode, with the usage guard on, and stops at a run cap (6 slices or 40 tickets, `.claude/kit.json` `autogrill`). The summary at the end has:
- one line per feature or slice;
- **CHECK THESE CHOICES**: every risky pick and where to change it (all picks are in each spec under `Decisions (autogrill)`);
- new packages with their safety verdict, and anything that needs you;
- the undo: `git reset --hard autogrill/<feature>/<time>`, which you run.

Then you check the code and the build, and push as usual. `autogrill continue <feature>` finishes a map. Only a message you type that *starts* with `autogrill` counts.

### Installs

Packages and tools a ticket needs install without asking you, from official sources only. A **new** package is checked first (`node scripts/dep-check.mjs`): it must exist, be widely used, not be brand new or one letter away from a famous name; its license and install scripts are reported. Tools come from Homebrew core (plus taps you allow), winget, apt in the cloud, or the official installers through `node scripts/install-tool.mjs` (rustup, uv, bun, deno). Never sudo, never `curl | sh`, never another package source: those stay yours.

### A bug

```text
/fix the CSV export drops names with commas
```

It finds the root cause, then asks once: **automate** (writes a test that fails because of the bug, fixes it through `/deliver`, commits as you, one report at the end) or **plan only** (the fix ticket is committed; you run `/deliver`). `/fix <bug> auto` or `"fix": {"afterDiagnosis": "auto"}` in `.claude/kit.json` skips the question. The same bug twice becomes a check that fails the build.

### Mutation testing

A test that passes proves little if it would also pass with the code broken. Matt Pocock's answer: mutate the code and see whether a test notices. `node scripts/mutate.mjs` changes only the lines a ticket touched, one small change at a time (`<` to `<=`, `&&` to `||`, `true` to `false`, a dropped `!`), and runs the tests against each one. /deliver does this for every ticket with logic, and the ticket's worker kills each survivor with a test. The score (for example `mutation 55→100%`) is in the end report, the run log and `/report`. It is information, not a gate: nothing fails because of the score, but review treats a survivor with no reason as a weak test.

| Stack | Engine |
|---|---|
| TypeScript / JavaScript | Stryker (`@stryker-mutator/core` and the runner for Vitest, Jest or Mocha; setup installs it) |
| Rust | cargo-mutants (`cargo install cargo-mutants`; setup installs it) |
| Python, Go, Kotlin and Java (Android too), or the two above without their tool | The kit's built-in engine: the same operator swaps, tests run through `node scripts/check.mjs --only test` (so a Gradle repo's `checks.test` command) |

Turn the per-ticket run off with `"mutation": {"off": true}` in `.claude/kit.json` (`/mutation-testing` still works).

### Small things

Just ask: "rename the button", "why is this slow", "where is X used". The router picks the right model for each request.

### Other commands

| Command | Use |
|---|---|
| `/deliver .scratch/<feature>/` | Build (or resume) a feature's open tickets; add `swarm` or `normal` to override once |
| `/feature continue <feature>` | Next decision ticket or next slice of a wayfinder map or a sliced build, in the mode it started in (add `auto` or `plan` to switch) |
| `/report` | One page: what shipped, what is blocked, how the debt moved |
| `/webperf` | Speed audit with honest numbers only |
| `/kit-review <range> [deep]` | The kit's bug-hunt review on any commit range; read-only |
| `/code-review` | Claude Code's own review (Anthropic's); `/code-review high --fix` for a quick bug hunt. Reads the same `REVIEW.md` |
| `/improve-codebase-architecture` | Find deeper refactors |
| `/reflect` | After a hard session: lessons become checks |
| `/mutation-testing` | Do the tests really test? Mutates a branch (`--base main`) or files you name, kills the survivors with tests, commits only tests |
| `/wait-what` | A reply did not land |

> Type **`/deliver`**, never `/ship`. Claude Code's built-in `/ship` pushes and opens a pull request.

### Finish: test and push

1. You test the **TEST IT YOURSELF** list.
2. Say **`push it, I authorize`** (in a cloud session: `ship it, I authorize`, which rebases onto `main` first).
3. The pre-push hook runs every check, then pushes. CI re-checks on GitHub. Pushing `main` deploys where Vercel is connected.

---

## 5. Words that unlock things

| You say | What it allows | For how long |
|---|---|---|
| `I authorize` | One push (never a force push), or edits to protected kit files | 30 minutes, this session only |
| `/project-setup ...` | Kit files and git identity during setup or update | 2 hours, this session only |
| "Automate" after the grill (or `/feature <idea> auto`) | Claude decides spec, tickets and map questions and builds every ticket and slice; never pushes | This feature, up to the run cap |
| "Automate until done" after the grill (or `until done` at the end of `/feature` or `autogrill:`) | The same, with no run cap; pauses near the plan limit and resumes by itself after the reset | Until the feature is built |
| `autogrill: <ideas>` (at the start of your message) | Claude answers the grill and the map itself and builds in swarm mode; never pushes | This run, up to the run cap |
| `go anyway` | Work while a second Claude session is open on the same folder | This session |
| `Floor-exception: <rule> <path> - <reason>` (in a commit message) | One silenced check that is right on purpose | That commit |

---

## 6. What runs by itself

| When | What |
|---|---|
| Every `/project-setup` run | Pulls the latest kit from GitHub |
| Every session start | Notes which app it runs in (CLI, desktop app, IDE, cloud: small swarm batches where no status line runs); sets you as git author; turns `.githooks/` on; warns about a second session; says if this repo's kit is behind; in the cloud, installs packages, crates and the Playwright browser |
| Every command Claude runs | The guard: blocks force push, deploys, publishing, live database, PRs, secrets, protected files, sudo, `curl \| sh`, other package sources, and a new package before its safety check |
| Every commit | Format, lint, typecheck or tests for the stack, secret scan, learned checks, new-dependency check (Claude's commits), author check (AI lines stripped), floor guard |
| Every ticket | Check red then green, fast checks, mutation testing on the changed lines (survivors killed with tests), a gate on written criteria, commit |
| Every feature | One bug-hunt review of the finished work (`kit-review`, rules from `REVIEW.md`), fixes committed as `review: …` |
| Every push | Push gate ("I authorize", every commit yours), then all checks |
| Every push on GitHub | CI per stack, end-to-end tests, `npm audit` or `cargo audit`, author check |

---

## 7. When something goes wrong

| You see | Do |
|---|---|
| `check: no format, lint, typecheck or test step found` | Run `node scripts/check.mjs --list`; name the commands in `.claude/kit.json` `checks` (or run `/project-setup update`) |
| A floor-guard refusal | Fix the code; if it is right on purpose, add a `Floor-exception:` line to the commit message |
| `BLOCKED by project guard` | Read the reason; a wrong block is a kit bug, report it, never work around it |
| `Paused: … resumes by itself after the reset` (until done) | Nothing: leave the session open. Closed it? Type `/feature continue <feature>` after the reset |
| `Kit v… here, v… installed` | `/project-setup update` in that repo |
| The kit pull failed | Check your GitHub login; `git -C ~/.claude/skills/project-setup pull` by hand |
| `dep-check: FAIL` or a refused commit naming a package | Claude picks a well-known package; to keep that one, install it yourself or add `"npm:<name>"` to `.claude/kit.json` `install.allowPackages` |
| `BLOCKED by project guard: sudo` | Run that command yourself; the end report says which and why |
| Session lock warning | Close the other Claude session on this folder, or say `go anyway` |
| `Kit hooks cannot run: Node.js was not found` (or `node: command not found` from a hook) | `brew install node` (or the nodejs.org installer), check `which node`, restart `claude`. Until then the guard blocks every tool on purpose |
| Anything else | `/project-setup help` or `/project-setup check` |

---

## 8. Releasing a new kit version (maintainer)

1. Change `SKILL.md`, `files/` or `docs/` in this repo.
2. Run the tests in a throwaway git repo: `node <kit>/tools/install.mjs .`, then `node .claude/tools/test-hooks.mjs` (all must pass; it also runs `scripts/mutate.mjs` in a scratch repo) and `node scripts/check.mjs --list`; repeat in a fake Rust repo and a fake TypeScript repo, with a changed line and `node scripts/mutate.mjs` in each.
3. Bump `VERSION` (and the title in `SKILL.md`), add a section to `docs/update-notes.md` if old repos need clean-up, commit as Kim, tag `vX.Y`.
4. Push with "I authorize". Every computer picks it up on its next `/project-setup` run; each repo updates when you run `update` there.

## Versions

| Version | What changed |
|---|---|
| v5.2 | Doubt review, floor guard, `/fix`, `/report`, `/webperf`, session lock, usage guard |
| v5.3 | Any stack (Rust, Python, Go), `/ship` renamed `/deliver`, CI fix |
| v6.0 | Split layout: short `SKILL.md` + exact `files/`, install by clone, self-updating, repo version notice |
| v6.1 | Hook launcher finds Node (nvm, fnm, Volta, Dock); no Node = guard blocks every tool with a fix message |
| v6.3 | Mutation testing (Matt Pocock): `scripts/mutate.mjs` mutates only the changed lines (Stryker for JS/TS, cargo-mutants for Rust, a built-in engine for Python, Go, Kotlin and Java), /deliver kills survivors with tests on every ticket, `/mutation-testing` skill, score in the end report, run log and `/report` |
| v6.2 | Autogrill (Claude answers the grill and the wayfinder map, swarm build, CHECK THESE CHOICES, undo tag, run cap); installs without asking from official sources, new packages safety-checked (`dep-check.mjs`, `install-tool.mjs`); detects CLI, desktop app, IDE or cloud; wayfinder maps build through slice folders (decision tickets are never built) |
| v6.4 | After the grill (and after /fix's diagnosis) one question: automate (spec, tickets, one run or slices, map questions answered by Claude one at a time, every ticket and slice built, undo tag) or plan only (spec and tickets committed, you run /deliver); `auto`/`plan` on the command or `feature.afterGrill` in `.claude/kit.json` skips it; automate is quiet: no chat until one final report, /deliver's reports go to `report.md`; the mode is kept in the plan for `/feature continue` |
| v6.5 | Until done: a third answer after the grill (or `until done` at the end of `/feature` or `autogrill:`) runs with no run cap, checks plan usage before each ticket (`swarm.mjs budget`), pauses cleanly at 95% of the 5-hour or 90% of the weekly limit, and an hourly resume job picks it up after the reset; a ticket cut off by a hard limit is stashed and rebuilt |
| v6.7 | Smarter until done: status line refreshes every 60 s so usage stays fresh while workers run; stale numbers in the CLI stop instead of building blind; stops at 85% of the 5-hour limit or when the next ticket would not fit (learned per-ticket cost); one one-shot resume just after the reset of the limit that binds (weekly or 5-hour) instead of an hourly job, plus a one-shot safety net; every ticket step saved as an off-branch checkpoint, and a ticket cut off mid-build is finished from its checkpoint instead of rebuilt |
| v6.8 | Bug-hunt review: new `kit-review` skill replaces Matt Pocock's `code-review` in /deliver (2 bug finders at standard, 3 at deep, plus the Standards, Spec and long-term axes; the `doubter` verifies every would-be Important with file:line proof; a red test per Important; ranked Important, Nit, Pre-existing). Claude Code's built-in `/code-review` is no longer hidden. `REVIEW.md` review rules at the repo root, read from the start commit and protected by the guard |
| v6.9 | Guardrail audit fixes: "I authorize" and setup unlocks are signed and kept outside the repo (`~/.config/project-setup-kit`, key unreadable to Claude's commands under the Mac sandbox), so a script can no longer fake one; the guard also checks the code a command runs (heredocs, `-e` strings, script files); the push gate spots Claude by its parent process too; `node` runs without asking only for the kit's scripts; CLAUDE.md (outside Learned rules), kit skills, agents, tools, the guide, CI and `skills-lock.json` are protected, `.gitignore` keeps its kit lines, protected paths match without case |
| v6.6 | Unhobbling pass (Anthropic's harness guidance, prompt-audit and harness-audit): one code review of the finished feature instead of one per ticket (each ticket keeps its red/green check, mutation testing, a gate on written criteria, and the doubt review when risky; `review.per: ticket` switches back), comments match the code around them, no line cap on worker replies, a `problems.md` log in unattended runs, guard messages that do not wait for an approval nobody can give |
