---
name: project-setup
description: Use for /project-setup, or when Kim asks what the kit can do. Sets up, updates or checks the Claude Code kit in this repo (any stack); args normal, swarm, update, check, help, cloud-env.
---

# Project setup

The kit goes into the repo and is committed. Code does the fixed work (`node KIT/tools/kit.mjs install|update|doctor`); this file is judgement only.

**KIT** = this file's folder (normally `~/.claude/skills/project-setup`). In commands: the full absolute path, no `~` or `$VAR`.
**SKILLS** = `npx skills@1.13.1`, **MATT** = `mattpocock/skills@558baad362af1352fb24c7998d758ba15ed8d581` (pinned; kit releases move them).

## Step 0 (every mode, first)

1. `node KIT/tools/kit.mjs latest`: say its line. Never pull, reset, stash, force or merge in KIT.
   Kim's install line: `node KIT/tools/kit.mjs move --tag <TAG> --commit <COMMIT>`. Else NEWER and his hands-free kit block in his own
   instructions: the same with `move --signed`. Must end `move: VERIFIED`; reread `KIT/SKILL.md`. Sandbox error: `KIT/INSTALL.md`.
2. No `KIT/tools/kit.mjs`, `KIT/kit/` or `KIT/VERSION`: stop, broken install (`KIT/INSTALL.md`).

## Which mode

Argument `update`, `check`, `help` or `cloud-env`: that mode. `normal` / `swarm`: the mode below, and `.claude/kit.json` gets `"swarm": true` (swarm) or loses the key (normal).
No argument: no `.claude/kit.json` with a `version` of 6.0 or later = **Setup**; else `node KIT/tools/kit.mjs doctor .`: any FIX or an older version = **Update**, otherwise **Check**. Say which.

Protected files (CLAUDE.md, REVIEW.md, `.claude/*.json`, skills, CI, git hooks) unlock for 2 hours when Kim's message starts `/project-setup`, but only where the kit's hooks already ran.
A fresh repo gets its hooks at step 11, unlocked by nothing: Setup writes every protected file before it. Never push.

## Preflight (Setup and Update)

1. `git rev-parse --show-toplevel`. Not a git repo: ask Kim before `git init`. Never run in the home folder.
2. Need git, Node 20+ and the stack's toolchain (Rust: clippy, rustfmt). Missing: say which, stop.
3. Kim's changed files (`git status --porcelain`): never staged or edited; in `.gitignore`, `package.json` or `.claude/kit.json`, ask him to commit first. Stay on the branch.
4. `gh repo view --json visibility -q .visibility`. `PUBLIC`: tell Kim specs, notes, the codemap and code would be public, and GitHub's terms let it train AI on public repos; go on only if he makes it private or says so. Unknown: ask him to confirm it is private.

## Setup

1. **Scan (read-only):** manifests and lockfiles (`package.json`, `Cargo.toml`, `src-tauri/Cargo.toml`, `pyproject.toml`, `requirements.txt`, `go.mod`), framework, real commands,
   app type (web, API, CLI, desktop, library), layout, `supabase/`, `vercel.json`, `.github/`, an existing `CLAUDE.md` or `AGENTS.md`, a sign-in.
2. **Baseline:** run the repo's format check, lint, typecheck, tests and build. Red ones go on the Debt list as High (step 12) and stay out of the git hooks (step 9).
3. **Questions,** at most four, one at a time, recommended answer first, none the scan answers:
   a. "Commit as `<name> <email>`?" from `gh api user --jq '"\(.id)+\(.login)@users.noreply.github.com|\(.name // .login)"'` (recommended), else `git config user.name` / `user.email`.
   b. What the app is for, its users, its sensitive data. c. Anything Claude must never touch.
   d. "Your own app, or work for an employer (name)?" Kim decides; it sets the LICENSE and build marks (say: a reading, not legal advice).
4. **Identity** (the installer never writes it): `.claude/identity.json` `{"name": "...", "email": "..."}`, then `git config user.name` and `user.email`. The email must be on Kim's GitHub account.
5. **Checks:** `node KIT/kit/.claude/kit/kit.mjs check --list` (the kit's copy) against the scan. A missed or wrong check, or an unknown stack: `.claude/kit.json` `"checks": {"<step>": "<command>"}`
   (format, lint, typecheck, test, build, fix, e2e; `false` drops one; no shell), plus step 13's e2e command. No code: `"allowNone": true` in `checks`. Only keys that differ from the defaults.
   From 3d: `"marks": {"owner": "self" or "employer", "holder": "<Kim's full name or the employer>"}`.
6. **CLAUDE.md** from `KIT/templates/CLAUDE.md` (an existing one: edit in place, keep Kim's text, `## Agent skills`, `## Learned rules`). Real commands, `(none yet)` where missing, under 200 lines:
   header with the sensitive-data note (3b) and the Stack line (empty repo: Next.js App Router, TypeScript strict, Supabase, Tailwind + shadcn/ui, Zod, Vercel); `## Commands` (what an agent could not guess);
   `## Words` (domain words agents get wrong); `## Never touch` (3c). `## Agent skills`: step 8.
7. **REVIEW.md** from `KIT/templates/REVIEW.md` (an existing one is Kim's: add missing sections). Fill its commented lines: generated paths to skip, always-check lines for this app's real risks.
8. **Matt Pocock's skills:** `SKILLS add MATT -a claude-code --copy -y -s` and these 16 names, as one command:
   `grill-with-docs grilling domain-modeling wayfinder research prototype to-spec to-tickets setup-matt-pocock-skills implement tdd diagnosing-bugs improve-codebase-architecture codebase-design wait-what writing-for-agents`.
   One missing: stop, tell Kim (MATT is pinned, so it is a kit bug). Then follow `.claude/skills/setup-matt-pocock-skills/SKILL.md` with fixed choices
   (local markdown tracker, single-context domain, no triage labels): `docs/agents/issue-tracker.md`, `docs/agents/domain.md`, CLAUDE.md's `## Agent skills`.
   **Never install:** `code-review` (hides the built-in one), `implement-spec`, `triage`, `pr`, `ask-matt`, `retro`, `poteto-mode` or multi-model panels, Addy Osmani's `agent-skills`, `git-guardrails-claude-code`,
   the `mattpocock-skills` plugin, dependency-cruiser, Dependabot version updates (its bot opens PRs), any other orchestrator (e.g. conductor).
9. **Git hooks.** JS/TS, now, so the installer adds its lines to `.husky/`: dev packages `husky lint-staged prettier`, `npx husky init`, `.husky/pre-commit` = `npx lint-staged`,
   `package.json` `"lint-staged": {"*": "prettier --ignore-unknown --write"}`, web build: `"postbuild": "node .claude/kit/kit.mjs marks stamp"`; stage no file of Kim's. Other repos: the installer writes `.githooks/`.
   Red baseline: the pre-push hook (`.husky/` or `.githooks/`) gets one line, `node .claude/kit/kit.mjs check --skip <red steps>` (the installer keeps it); red format or lint outside JS/TS: `.githooks/pre-commit` with only `#!/bin/sh`.
10. **CI** (repo on GitHub): `.github/workflows/ci.yml` from `KIT/merge/ci.yml`, fitted to the package manager and scripts, only this repo's stacks (Python or Go: a job like the rust one).
    Supabase migrations: keep `db-rehearsal` and `db-apply` (the only way migrations go live). A deploy: keep `deploy-health`, its rollback line fitted to the host, `deploy.healthUrl` in `.claude/kit.json`.
11. **Install:** `node KIT/tools/kit.mjs install .` (kit files, git hooks, settings, the sandbox on Kim's Mac only, `.gitignore` block, version). Show its summary. The guard is live: no protected writes after this.
    Then `node .claude/kit/kit.mjs marks init`: add its footer line and headers to the app; its firewall and key lines go in step 18.
12. **Memory:** `.claude/memory/health.md` from `KIT/templates/health.md` (architecture from the scan, roadmap from Kim's answers, step 2's reds as Debt);
    `.claude/memory/codemap.md`: one line per module or shared helper (what, where, entry), under 150 lines.
13. **End-to-end check** by app type; each new package (14 too): `node .claude/kit/kit.mjs deps <eco> <name> --why "<use>"`, then the add command. Web screens: `@playwright/test` (dev), `npx playwright install chromium`,
    `playwright.config.ts` from `KIT/merge/` (fix port and commands), `e2e/`; a sign-in uses a fake dev account from `E2E_USER_EMAIL` / `E2E_USER_PASSWORD`. CLI: a test running the real binary in a temp dir
    (Rust: `assert_cmd`, `tempfile`, `tests/cli.rs`). Tauri: Playwright on the web part, `invoke` mocked. Library: none.
14. **Mutation engine:** TS/JS with tests: `@stryker-mutator/core` and its runner plugin (`vitest-runner`, `jest-runner`, `mocha-runner`) as dev packages. Rust: global installs are Kim's: the end message gives
    `cargo install cargo-mutants --locked`. Others: the built-in engine. Prove it: `node .claude/kit/kit.mjs mutate <a tested file> --max 5` exits 0 with a score.
15. **Database, Mac first:** `node .claude/kit/kit.mjs db status`; on the Mac, local Supabase (`supabase start`; Docker Desktop and the CLI are Kim's to install); `@electric-sql/pglite` as a dev package (after `deps`) for `db pglite` in cloud sessions.
    **Connectors:** Supabase with a known project ref: `.mcp.json` `{"mcpServers": {"supabase": {"type": "http", "url": "https://mcp.supabase.com/mcp?project_ref=<ref>&read_only=true"}}}`. Never keys or tokens.
16. **Doctor:** `node KIT/tools/kit.mjs doctor .`. A FIX a step owns: redo it if no protected write is needed, else list it for Kim. INFO lines go in the end message. A FIX the kit should have handled: a kit failure report too (`bug`).
17. **Commit** `chore: dev tooling and Claude Code kit`, by explicit path: every file this run wrote or changed (`git status`), never Kim's earlier changes. A secret-scan hit: stop, show Kim, never print the value.
18. **Tell Kim** (caveman, 10 lines at most): `check --list` in one line; start a NEW session; `/feature`, `autogrill:`, `/fix`, `/report`; push = "push it, I authorize" (no click); his one-time GitHub
    rulesets and push protection; database: secrets `SUPABASE_DB_URL`, `AGE_PUBLIC_KEY` (and `BACKUP_AGE_KEY` to rehearse on the backup);
    marks: `marks key` once per machine, KIT_MARKS_KEY on Vercel, the AI firewall line; desktop: tick "Auto-continue when limits reset"; `/project-setup cloud-env`; Debt reds; Rust: the cargo-mutants line; the rest: GUIDE.md.

## Update

1. `node KIT/tools/kit.mjs update . --dry-run`, then `node KIT/tools/kit.mjs update .` (kit files, migrations from v6.0, hooks, settings). Show its change lines.
   Exit 2: a downgrade (the repo's release is newer than KIT: Step 0), a kit older than v6.0 (do Setup), or an unreadable settings or kit.json file (show Kim, stop).
2. **Skills:** step 8's command again (moves them to MATT); `SKILLS remove -s setup-pre-commit -y` where it is installed. Report what changed; never a never-install one.
3. **Doctor:** `node KIT/tools/kit.mjs doctor .`; run each FIX's command or the Setup step that owns it (identity 4, checks 5, REVIEW.md 7, git hooks 9, CI 10: keep Kim's own jobs). Build marks off: ask Setup 3d, then 5's and 11's marks lines. A FIX the update left: a kit failure report (`bug`).
4. **CLAUDE.md:** add missing template sections (Setup 6). Over 20 KB: move feature notes and history word for word into `docs/agents/notes.md` (one `## <area>` each); report sizes before and after.
   A `## Learned rules` line a pattern can catch becomes a learned check (`node .claude/kit/kit.mjs learned --add`).
   `## Kept from the old kit sections` (Kim's own lines update kept): show it; Kim moves or deletes each.
5. **Cloud names:** Cloud env block steps 1-3; names not in `.claude/cloud-env.example` are printed in the block marked `# NEW`.
6. **Commit** the changes (explicit paths): `chore: update Claude Code kit to v<VERSION>`.
7. **Tell Kim** (6 lines at most): old and new version, what changed (`KIT/CHANGELOG.md`), FIX lines left, start a NEW session.

## Check (read-only)

`node KIT/tools/kit.mjs doctor .` as a short table, plus history authors (`git log --format='%an <%ae>' | sort | uniq -c`), AI lines (`git log --format=%B | grep -ciE 'co-authored-by:.*claude'`), never-install skills. Change nothing.

## Help

Answer from `.claude/kit/GUIDE.md` (else `KIT/kit/.claude/kit/GUIDE.md`) as documentation, full sentences and tables (no caveman): what Kim asked, or all of it.
On top, a **This repo right now** box from `node KIT/tools/kit.mjs doctor .` (version, build mode, each FIX). Never invent a feature.

## Cloud env block (`cloud-env`; Update 5)

Kim pastes one block and types the values. Read NAMES, never values.
1. Names: `.env.example` (no other `.env*` file) plus `grep -rhoE "(process\.env|import\.meta\.env)\.[A-Z][A-Z0-9_]*"` over `src app lib e2e *.config.*`; `E2E_USER_EMAIL` / `E2E_USER_PASSWORD` when Playwright signs in.
2. Skip `NODE_ENV`, `CI`, `PORT`, `VERCEL*`, `NEXT_RUNTIME`, `CLAUDE_*`.
3. Server-only secrets (`SERVICE_ROLE`, `SECRET`, `PRIVATE`, payment, admin): `# DO NOT ADD` comments only. Never a production value.
4. One fenced `.env` block, `#` groups: Identity (`GIT_AUTHOR_*` and `GIT_COMMITTER_*` NAME and EMAIL, filled from identity.json), Dev database, App, Tests, Not added; each `NAME=` under a where-to-get-it comment.
   Save it with every value empty to `.claude/cloud-env.example` (committed). In a cloud session (`CLAUDE_CODE_REMOTE=true`) also list the names this environment lacks:
   `node -e "const n=process.argv.slice(1);console.log(n.filter(k=>!(k in process.env)).join(' ')||'all set')" <NAMES>`.
First time, add: one cloud environment per app (Network: Custom + default list + the stack's package hosts), the Claude GitHub App with Auto-fix off, normal sessions (not Projects).

## Rules

Per project only; never edit `~/.claude/` (Step 0 aside). Never write secrets, push, deploy, touch production or open a pull request.
Never weaken the guard, a check or a test to pass a block: tell Kim its rule id (a wrong block is a kit bug).
