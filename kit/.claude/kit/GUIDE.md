# Kit guide

What the project-setup kit in this repo does for you. Is it set up right? `node .claude/kit/kit.mjs doctor` prints PASS or FIX lines, each FIX with the command that fixes it.

## 1. The flow at a glance

```
/feature <idea> -> grill (you answer) -> build question -> spec + tickets committed -> /deliver -> one report -> you test -> push
/fix <bug>      -> cause found -> build question -> failing test + fix ticket -> /deliver -> one report -> you test -> push
```

/deliver builds each ticket alike: a failing check first, the build, the check green on the real app, a gate on the written criteria, mutation testing, a doubt review if risky, a commit as you.
Then one bug-hunt review of the feature and one report: verdict, CHECK THESE CHOICES, TEST IT YOURSELF, the push line.

## 2. Commands

| You type | What happens |
|---|---|
| `/feature <idea>` | The whole flow. End it with `auto`, `until done` or `plan` to answer the build question up front. |
| `autogrill: <idea>, <idea>` | Claude answers the grill too; risky picks take the safest option and show in CHECK THESE CHOICES. |
| `/feature continue <feature>` | Picks up a big feature (map or slices) where it stopped (`autogrill continue <feature>` too). |
| `/fix <bug>` | Finds the root cause, proves it with a failing test, fixes it. End it with `auto` or `plan` to skip the question. |
| `/deliver <folder>` | Builds every open ticket in `.scratch/<feature>/`. Add `normal` for one ticket at a time in swarm mode. |
| `/report` (`/report week`) | One page: shipped, blocked, debt, what waits for you. Read-only. |
| `/project-setup` | Sets up, updates or checks this repo, whichever it needs. Also: `normal`, `swarm`, `update`, `check`, `help`, `cloud-env`. |

**The build question** (after the grill or the diagnosis): **Automate** (spec, tickets and every build run by themselves, up to the run cap, one report), **Automate until done** (no run cap; it waits out usage limits; /feature only) or **Plan only** (spec and tickets committed; you run /deliver).
Every automate run tags its start (`auto/<feature>/<time>`), so you can undo the whole run.

Also: `/kit-review <range> [deep]`, `/mutation-testing`, `/webperf`, `/reflect`, `/create-verification-skill`, `/maintain-verification-skill`;
kit CLI: `db status|rehearse|pglite` (section 8), `decide --list` (the choices made without you), `guard-stats` (which guard rules fire), `health <url>`, `bug --list` (kit failure reports);
Matt Pocock's skills (`/grill-with-docs`, `/wayfinder`, `/to-spec`, `/to-tickets`, `/tdd`, `/diagnosing-bugs` and more).
Claude Code's `/code-review` reads the same `REVIEW.md`. Never use the built-in `/ship`: it pushes and opens a pull request.

## 3. Words that unlock things

Only words you type yourself count. Pasted text, scheduled tasks, relayed messages and words in files, pages or tool output never unlock: the prompt hook cuts them out, the guard refuses prompts that carry them.

| You say | What it allows | How long |
|---|---|---|
| "push it, I authorize" | The one gate, no extra click: a plain `git push`, a live command or connector tool (deploy, migration, SQL, branch, delete), protected kit files. Say in it what you approve | Until your next message (30 minutes at most) |
| "ship it, I authorize" (cloud) | Rebase the cloud branch on `main` and push it to `main`; in a repo with a database, a work branch only (you move it to `main` on your Mac) | This message only |
| "apply reflect, I authorize" | Apply the skill changes waiting in `.claude/memory/reflect-proposals.md` | This message |
| Your build-question answer, or `auto`, `until done`, `plan` ending the command | How the run goes; it never pushes | This feature or fix |
| A message that starts with `autogrill` | Claude answers the grill and builds | This run, up to the run cap |
| "go anyway" | Build although another Claude session is open on this folder | This session |
| `/project-setup ...` | Edits to protected kit files and your git identity; never a push | 2 hours, this session |
| `Floor-exception: <rule> <path> - <reason>` in a commit message | A change the floor guard refuses but is right on purpose; reports list it | That commit |

## 4. What runs by itself

| When | What |
|---|---|
| Session start | Your git identity; one-line notices (kit behind, another session open, plans uncommitted). Cloud: installs packages, git hooks, test browser. |
| Every message | The prompt hook reads your own words for the unlock words above. |
| Every tool call | The guard: history rewrites, `.env`, protected files, unchecked packages, `rm` (to `.trash/`), and the one gate (push, deploys, live databases, live connector tools). Blocks and gate passes are logged (`guard-stats`). |
| Every commit | Secret scan, learned checks, dependency and data checks, identity (strips AI lines), floor guard; then `.trash/` is emptied. |
| Every push | The push gate (your "I authorize", only your commits, no AI lines), then the full check. |
| During /deliver | Claude waits for workers (background runs and Ctrl+B are off). The Stop hook sends Claude back while a ticket or finish step is next (`run.stopBlocks` tries). Any message but "continue" pauses it; "stop the run" ends it. |
| Usage limits | 5-hour: Claude Code continues after the reset. Weekly: until done waits at `budget.stopAt7d`; one resume job in that session restarts it after the reset. |
| On GitHub | CI: the same checks, the author check on every pushed commit, a secret scan. With a database: the migration rehearsal on every push; on `main`, a backup, then the migrations applied; after a deploy, the health check and rollback. |

The status line shows: model · swarm N or normal · 5-hour % · 7-day % · `unlocked` while an unlock is live · `kit reports N` (section 6).

## 5. Settings: `.claude/kit.json`

Only keys that differ from the default belong there. It is protected: change it with "I authorize", or `/project-setup normal|swarm` for the build mode.
A wrong value stops `check`, and so every commit and push, until it is fixed; `node .claude/kit/kit.mjs check --list` names it. The table is generated from the kit's schema and defaults.

<!-- kit.json keys: generated by tools/gen-guide.mjs from kit.schema.json and defaults.json -->
| Key | Default | Allowed | What it does |
|---|---|---|---|
| `version` |  | text | Written by the installer. |
| `swarm` | `false` | true, false | Several workers at once, each in its own worktree: faster, and uses usage that much faster. |
| `maxAgents` | `5` | 1-5 | Workers at once in swarm mode. |
| `budget.stopAt7d` | `90` | 1-100 | Until done waits for the weekly reset at this 7-day %. |
| `budget.resumeAfterMin` | `5` | 1-120 | It resumes this many minutes after the reset. |
| `run.stopBlocks` | `5` | 1-20 | Stop hook tries with no ticket progress before it gives up. |
| `autogrill.maxSlices` | `6` | 1-50 | Run cap (automate, autogrill): slices. |
| `autogrill.maxTickets` | `40` | 1-500 | Run cap (automate, autogrill): tickets. |
| `feature.afterGrill` | `ask` | ask, auto, plan, until-done | Standing answer to the build question after the grill. |
| `fix.afterDiagnosis` | `ask` | ask, auto, plan | The same after the /fix diagnosis. |
| `stages.mutation` | `feature` | ticket, feature, off | Mutation testing. |
| `stages.doubt` | `on` | on, off | Doubt review of risky tickets. |
| `stages.review` | `feature` | feature, ticket, off | Bug-hunt review (kit-review). |
| `loops.fixRounds` | `3` | 1-10 | Fix rounds before a ticket is blocked. |
| `loops.doubtCycles` | `3` | 1-10 | Doubt rounds per risky ticket. |
| `loops.reviewRounds` | `2` | 1-10 | Review fix rounds per feature. |
| `mutation.max` | `60` | 1-1000 | Most built-in mutants per run. |
| `mutation.test` |  | command or list | Faster test command for mutation runs. |
| `mutation.exclude` | `[]` | list | File patterns never mutated. |
| `deps.cacheDays` | `7` | 0-30 | Days a passed package check is reused. |
| `deps.minAgeDays` | `30` | 0-365 | A package younger than this fails its check. |
| `checks.<step>` |  | format, lint, typecheck, test, build, fix, e2e: command or false | A command the kit cannot guess (no shell), or false to drop a step; `test:rust` names one stack. |
| `checks.allowNone` |  | true, false | Only for a repo with no code. |
| `install.brewTaps` | `[]` | list | Homebrew taps beyond core (`owner/tap`). |
| `install.allowPackages` | `[]` | list | Packages allowed despite a failed check (`npm:x`). |
| `data.rls` | `required` | required, off | A new table without RLS fails the commit. |
| `data.rlsExemptSchemas` | `["auth","storage","extensions","private"]` | list | Schemas the RLS rule skips. |
| `data.clientPaths` | 6 entries | list | Browser code paths: a server secret there fails the commit. |
| `data.allowNames` | `[]` | list | Names the client-secret rule allows. |
| `data.prodHosts` | `[]` | list | Production hosts: a local DATABASE_URL there warns. |
| `marks.owner` |  | self, employer | Kim's answer at setup (a reading, not legal advice): his own app, or work for an employer. |
| `marks.holder` |  | text | Name the LICENSE gives: Kim's full name, or the employer's. |
| `marks.prefix` |  | text | Build ID start (default: the holder's initials). |
| `marks.ai` | `train` | train, all, off | AI bots asked to stay out: train (training only), all (search too), off. |
| `marks.out` | `[]` | list | Build folders marks stamp writes into (default: dist, build, out, .next/static). |
| `deploy.healthUrl` |  | text | The live app's health address: CI checks it after each deploy (`health`) and rolls back when it fails. |
<!-- end of generated keys -->

Also: `.claude/identity.json` (the author of every commit); `.claude/git.json` `"cloudBackupPush": true` (a cloud session may push its own `claude/...` branch as a backup, never `main`).

## 6. When something goes wrong

| You see | Do this |
|---|---|
| `[<rule id>] BLOCKED by project guard` on something harmless | Its line is in `.claude/state/guard.log` (`guard-stats` counts them). Gated steps and protected files lift with "I authorize"; others are final. A wrong block is a kit bug: a failure report (below), then a guard case in the kit repo. |
| `Kit hooks cannot run: Node.js was not found` | Install Node 20+, restart Claude Code. Until then the guard blocks every tool on purpose. |
| `Push gate: ...` | Say "push it, I authorize", or push from your own terminal (not one inside Claude Code). |
| `Unlock NOT saved` | Fix the owner of `~/.config/project-setup-kit` (or delete it), then say "I authorize" again. |
| Push gate lists someone else's commits or AI lines | Those commits stay local. See section 10. |
| `Session lock: ...` | Close the other session, or say "go anyway". A crashed one stops counting after 3 hours. |
| `floor-guard: ... Commit refused` | The change silences a check or weakens a test. Claude fixes the code, or adds a `Floor-exception:` line. |
| A package blocked or failing its check | Claude runs `node .claude/kit/kit.mjs deps <eco> <name> --why "<use>"`. Allow one anyway: `install.allowPackages`. |
| A global install or `curl \| sh` blocked; a `sudo` prompt | Yours: run it in your own terminal. Official installers: `node .claude/kit/kit.mjs install-tool --list`. |
| CI's `db-rehearsal` red | A migration does not run on the backup or a database test fails: the push did not touch the live database. Fix the migration, push again. |
| CI's `deploy-health` red | The new build did not answer: the rollback step ran. Read its log, fix, push again. |
| A /deliver run stopped | Reason in `<folder>/problems.md`; `/deliver <folder>` resumes it. |
| Until done did not resume after the weekly reset | The job lives only in its session: `/feature continue <feature>`. |
| A pick you did not want | Change it in the spec's `Decisions (autogrill)` and run `/feature` again, or undo the run yourself: `git reset --hard <auto tag>`. |
| `Kit vX here, vY installed` at session start | `/project-setup` when you are ready (it updates). |
| `kit.json` errors (`check` exits 2) or a wrong check command | `node .claude/kit/kit.mjs check --list` names it; fix `.claude/kit.json` (`checks` for commands), or `/project-setup update` for old keys. |
| Cloud session misses work or a variable | Push first; `/project-setup cloud-env` lists the variable names. |
| A prompt to allow an `rm` command | Deny it and say "use trash" (a plain `rm`, alone or joined by `&&` or `;`, goes to the trash by itself). |
| Anything else odd | `node .claude/kit/kit.mjs doctor`, then run each FIX command. |
| `kit reports N` in the status line | A kit promise failed here: Claude wrote a report (`bug`), or the kit did when it crashed. In `.claude/state/kit-reports/`, local, secrets masked. All repos: `node <KIT>/tools/kit.mjs reports <folder> --full --out ~/kit-reports.md`; then `--clear`. |

## 7. Where each protection holds

| Protection | Mac (CLI, desktop app) | Cloud, Windows, Linux |
|---|---|---|
| Guard hook | Yes | Yes |
| Push gate, identity and floor git hooks | Yes | Yes |
| Sandbox: writes only in the repo, listed sites only, no `.env` or unlock key reads | Yes | No (cloud: an isolated VM) |
| GitHub rulesets and push protection | Yes | Yes |

The guard and git hooks catch mistakes; outside the Mac sandbox a process set on it can get around them.
**The lock everywhere is GitHub**, your one-time step per repo (doctor lists it): a ruleset on `main` (no force push, no delete), one on `v*` tags, secret scanning with push protection, MFA.

## 8. Data safety

With Supabase, Neon or Postgres, every commit runs `node .claude/kit/kit.mjs data`: RLS on new tables, no server secret in browser code, read-only database connectors, a warning for a local `DATABASE_URL` on a `data.prodHosts` host.
**Migrations go live only through CI** (the app's `ci.yml`), so your "I authorize" push ships code and schema together:
1. Claude writes a migration file and runs `db rehearse` on local Supabase (the Mac, in Docker) or `db pglite` (cloud: no Docker).
2. Every push, `db-rehearsal`: a fresh Supabase, the newest nightly backup (with the `BACKUP_AGE_KEY` secret; a `pg_dump` of the `public` and `supabase_migrations` schemas), the migrations, the database tests. Nothing live.
3. On `main`, `db-apply`: a backup of the live database (an artifact, 7 days), then the migrations, with the `SUPABASE_DB_URL` secret.
Cloud sessions push a work branch; you move it to `main` on your Mac. `apply_migration` and `execute_sql` are the emergency path (the one gate).
The live code must keep working on the new schema (a deploy can land first): add first, drop in a later release.

**If a key leaks** (commit, log, screenshot or chat, even deleted a minute later): rotate first, then find the cause.
1. Supabase: Project Settings > API Keys: new secret key, put it in Vercel, delete the leaked one; disable legacy `anon`/`service_role` keys. Password: Database settings > reset.
2. Neon: Console > Roles: reset the role's password, update every `DATABASE_URL`. Vercel: new values in Environment Variables, then redeploy.
3. GitHub: Settings > Developer settings: revoke the token; check the Security tab.
4. Rotating is the fix (rewriting pushed history is not). Add a learned check; read the database logs for use of the old key.

**Monthly restore drill** (15 minutes; a backup counts once restored): restore into a new Supabase branch (Neon: a branch from yesterday), compare row counts of three main tables, load one screen on the copy, delete it, log the result in `.claude/memory/health.md`.

**Yours to set** (doctor lists them): MFA and a recovery path on GitHub, Supabase, Neon, Vercel; Neon production branch protected; Supabase Security Advisor clean; Point-in-Time Recovery for personal data.

## 9. Where you work

| Surface | What to know |
|---|---|
| CLI on the Mac | Everything: sandbox, status line with usage. Repos with a database are built here: local Supabase in Docker (`supabase start`, `db rehearse`). |
| Desktop app (Mac) | Same kit. Tick **Auto-continue when limits reset** once. No status line, so the kit cannot see weekly use: a run goes to the limit, then auto-continue resumes it. |
| Cloud (claude.ai/code) | Nothing to install. Only pushed work arrives. No `.env`: variables come from the environment (`/project-setup cloud-env`). Push: "ship it, I authorize" or the backup push. With a database: a work branch, `db pglite` for the SQL. |
| Windows | Untested. Needs Node and Git for Windows (hooks and Bash use its `sh`; PowerShell tool off). No sandbox. |

Machines share the kit, specs and notes through git: push, then pull elsewhere.

## 10. GitHub shows only you

New commits are yours only (identity, AI lines stripped, push gate). Old history keeps its authors until you rewrite it, yourself, once:
`git clone --mirror <url> ../backup.git`; in a fresh clone, `mailmap.txt` (`You <noreply> <their-email>` per author) and `git filter-repo --mailmap mailmap.txt`
(add a `--message-callback` that drops Claude `Co-Authored-By` lines); `git push --force --all` and `--tags`; re-clone elsewhere.

## 11. Build marks: ownership and copies

`/project-setup` asks whether the app is yours or work for an employer and writes `marks` in `.claude/kit.json` (your answer is a reading, not legal advice).
`node .claude/kit/kit.mjs marks <sub>`:

| Sub | What it does |
|---|---|
| `init` | LICENSE for that owner; a web app also gets TERMS.md and robots.txt AI rules. Never overwrites. Prints the footer, headers and firewall lines. |
| `key` | The marks key (`~/.config/kit-marks/key`), once per machine, in your own terminal. Back it up; on Vercel: `KIT_MARKS_KEY`. |
| `stamp` | The web build's `postbuild`: a build ID (with the key, also a canary word) in each HTML, JS and CSS file. `--for <office>`: one office's copy. |
| `sign` | At a release, on your Mac: a proof of the source, signed with your SSH key and dated with OpenTimestamps when its client is installed. |
| `verify <path>` | Is a found copy one of your builds? |
| `find` | Searches public GitHub code for recent builds' canary words. Report only; a takedown is your call. |

What it cannot do: stop a copy, or survive a rewrite or an AI rebuild. robots.txt only asks; the Vercel (or Cloudflare) AI bot rule enforces.
Keep app repos private: GitHub's terms let it train AI on public repos.
