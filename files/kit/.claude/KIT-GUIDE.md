# Claude Code kit guide (project-setup v6.9)

What this repo's Claude Code kit does, how to use it, and where its limits are. Ask "what can the kit do?" or run `/project-setup help` to see this guide. Claude answers from this file and checks it against the repo's real state.

## 1. Overview

| Part | What it is |
|---|---|
| Way of working | Matt Pocock's flow (grill, spec, tickets, test-first build, two-axis review inside a bug-hunt review) with Lauren Tan's finish (proven on the real app, a mistake made twice becomes a check) and Addy Osmani's guards (doubt review, docs over memory, floor guard, small tickets) |
| Two flows | `/feature`: you answer the grill questions; spec, tickets, build, checks, commits and one review of the finished feature run by themselves. `/fix`: you describe the bug; cause, failing test, fix and commit run by themselves |
| Autogrill | Start a message with `autogrill:` and Claude answers the grill itself (your words first, then how the repo already works, then the recommended answer), builds every feature (and every slice of a big map) in swarm mode, and lists the risky picks under CHECK THESE CHOICES. Never pushes |
| Installs | Packages and tools the work needs install without asking you, from official sources only; a new package is safety-checked first; sudo stays yours |
| Router | Every message gets the right helper: Claude itself, a Haiku scout that only reads, or a worker tier sized to the task |
| Normal or swarm | Normal: one ticket at a time. Swarm: up to 5 workers at once, each on the model the task needs, each in its own copy of the repo (git worktree). Chosen at setup or update. Swarm drops to normal by itself when plan usage runs low |
| Proof | A check written before the build fails, then passes after it; for screens, `verify-<app>` drives the real app and keeps evidence. /deliver creates `verify-<app>` by itself the first time |
| Mutation testing | Matt Pocock's check on the checks: small bugs are planted one at a time in the lines a ticket changed (`<` to `<=`, `&&` to `||`, `true` to `false`), and the tests must notice. Any they miss (survivors) get a new test, never a code change. The score is information in the end report, not a gate |
| Quality | Lauren Tan's and Matt Pocock's principles in CLAUDE.md; lint, typecheck, tests and learned checks block a bad commit; the floor guard refuses a commit that silences a check or makes a test easier; risky tickets get a fresh-eyes doubt review; the ratchet reports the trend |
| Safety | The guard blocks dangerous commands (also inside `bash -c`, `timeout`, one-line scripts, and the code a script or heredoc runs); "I authorize" is signed and kept outside the repo, so a script cannot fake it; git's push gate lets Claude push only after it (Claude is spotted by its variables or its parent process); secret scan; Mac sandbox |
| Only you on GitHub | Every commit is yours; AI lines are stripped; the push gate refuses any commit by someone else; no pull requests |
| No prompts | Routine commands are pre-approved, deletes go through the trash script, checks are one command, /deliver runs in one turn |
| Mac, Windows, cloud | The kit, specs, tickets and notes are committed, so every machine and cloud session has them. Each session notes which app it runs in (CLI, desktop app, IDE, cloud) and adapts: small swarm batches where no status line runs, the test list in the desktop app's browser pane |
| One session per folder | A second Claude session on the same folder is announced; /deliver, /feature and /fix wait until you close one or say "go anyway" |
| Report | `/report`: one page on what shipped, what is blocked and how the debt moved |
| Kit home and updates | The kit lives on your computer in `~/.claude/skills/project-setup` (a clone of your private `project-setup-kit` repo). Every `/project-setup` run pulls the latest kit first; a session in this repo tells you when its kit is behind, and `/project-setup update` brings it up to date. The version is in `.claude/kit.json` |

## 2. Commands you type

| Command | What it does | Model |
|---|---|---|
| `/feature <idea>` | The whole flow: you answer the grill, then pick **automate** (spec, tickets, any map questions and /deliver on every ticket run by themselves) or **plan only** (spec and tickets committed, you run /deliver). End with `auto`, `until done` or `plan` to skip the question; add `swarm` or `normal` to override the build mode once | Opus, then workers |
| `autogrill: <idea>, <idea>` (or `/feature autogrill <idea>`) | The same, but Claude answers the grill; several ideas build one after another; `autogrill continue <feature>` finishes a map | Opus, then workers (swarm) |
| `/feature continue <feature>` | Picks a wayfinder map or a sliced build up where it stopped, in the mode it was started in (end with `auto` or `plan` to switch) | Opus, then workers |
| `/fix <bug>` | Bug to committed fix: finds the cause, then asks once: **automate** (writes a test that fails because of the bug, fixes it through /deliver, one report at the end) or **plan only** (fix ticket committed, you run /deliver). End with `auto` or `plan` to skip the question | Opus high, then workers |
| `/report` (`/report week`) | One page: shipped, blocked, debt, commits waiting for your push. Read-only | Sonnet low |
| `/webperf` | Speed audit of your pages; numbers only when measured (Lighthouse on a local production build, or a report you give) | Sonnet |
| `/grill-with-docs` | Only the interview, when you want to think before building | Opus |
| `/wayfinder` | Charts huge work as a map of decision tickets (questions to settle) until the way is clear; /feature runs it for huge work and then cuts the build into slices | Fable (Opus when Fable is off) |
| `/to-spec`, `/to-tickets` | Spec, then tickets with a `Verify by:` check each | Sonnet |
| `/deliver .scratch/<feature>/` | Builds every open ticket, fully automatic (`swarm` / `normal` to override) | Sonnet + workers |
| `/verify-ticket <ticket>` | Checks one ticket: red before, green after, app evidence | Sonnet |
| `/create-verification-skill` | Writes `verify-<app>` (/deliver does this by itself the first time) | Opus |
| `/maintain-verification-skill` | Re-checks the verify map (/deliver runs it for changed features) | Sonnet |
| `/reflect` | Turns lessons from a hard session into checks; skill changes wait for your "apply reflect, I authorize" | Sonnet |
| `/mutation-testing` (`--base main`, or files) | Do the tests really test? Mutates a branch or the files you name, kills the survivors with tests, commits only tests. /deliver runs it per ticket by itself | Sonnet |
| `/diagnosing-bugs` | Only finds the cause of a bug, no fix (`/fix` uses it) | Opus |
| `/improve-codebase-architecture` | Looks for deeper, simpler structure | Opus |
| `/wait-what` | Re-explains the last reply in plain words | Sonnet |
| `/research`, `/prototype` | Quick research or a throwaway prototype | Sonnet |
| `/kit-review <range> [deep]` | The kit's review on any commit range (e.g. `main~5..HEAD`): bug finders in parallel, your Standards and Spec axes, a fresh-context check that keeps only findings with file:line proof, ranked Important, Nit, Pre-existing. Read-only. /deliver runs it on every finished feature | Sonnet (finders Opus at deep) |
| `/code-review` | Claude Code's own review (Anthropic's), free again since v6.8: `/code-review high --fix` for a quick bug hunt. It reads the same `REVIEW.md` | session |
| `/tdd`, `/implement` | Used inside /deliver; `/implement` suits one small change you are watching | Sonnet |
| `/project-setup check` | Health check of the kit (read-only) | session |
| `/project-setup update` | Updates skills and kit files; `update swarm` or `update normal` switches the mode | session |
| `/project-setup cloud-env` | Prints the paste-ready cloud environment variables | session |
| `/project-setup help` | Shows this guide | session |

## 3. Words that unlock things

| You say | What it allows | How long |
|---|---|---|
| "push it, I authorize" | Claude may push (never force) and edit protected kit files | This message only (at most 30 minutes) |
| "ship it, I authorize" (cloud) | Rebase the cloud branch on `main` and push it to `main` | This message only (at most 30 minutes) |
| "apply reflect, I authorize" | Apply the skill changes waiting in `.claude/memory/reflect-proposals.md` (skills are protected) | This message |
| "Automate" (your answer to the question after the grill, or `auto` at the end of `/feature <idea>`) | Claude writes the spec and tickets without stopping, answers any map questions itself (risky picks listed under CHECK THESE CHOICES) and runs /deliver on every ticket and slice; tags the start so you can undo; never pushes | This feature, up to the run cap; recorded in the plan, so `/feature continue` keeps it |
| A message that starts with `autogrill` | Claude answers the grill and the map for this run, and builds in swarm mode (the usage guard stays on). Only your own typed message counts, never the word in a file or web page | This run (up to the run cap: 6 slices or 40 tickets, `.claude/kit.json` `autogrill`) |
| "go anyway" | /deliver, /feature and /fix run although another Claude session is open on this folder | This session |
| `/project-setup ...` | Edits to protected kit files, your git identity and the mode; never a push | 2 hours, this session |

## 4. Everyday flows

**New feature:** new session, `/feature <idea>`, answer the questions. Then one question: **Automate the rest** (Claude decides the spec, the tickets and whether to build in one go or in slices, goes straight on to /deliver without stopping, builds every ticket and slice, and writes nothing until one final report when it is done, with an undo tag) or **Plan only** (the spec and tickets are committed and you run `/deliver .scratch/<feature>/`). Always the same answer? Set `"feature": {"afterGrill": "auto"}` (or `"until-done"`, `"plan"`) in `.claude/kit.json` with "I authorize", or end the command with `auto`, `until done` or `plan`.

**Until done:** the third answer (or `until done` at the end of `/feature` or an `autogrill:` message). Automate with no run cap: before each ticket it checks your plan usage (`node scripts/swarm.mjs budget`), and at 85% of the 5-hour limit or 90% of the weekly one, or sooner when the next ticket would not fit (it learns what a ticket costs), it finishes what is in flight, commits, says one line (`Paused: 5-hour use at 86% ... Resumes by itself at 14:07, after the reset`) and stops. One resume job (Claude Code's scheduler, this session only) types `/feature continue <feature>` once, a few minutes after the reset of the limit that stopped it: the 5-hour reset, or the weekly one (no hourly tries into a limit). While it builds, a one-shot safety net sits just after the 5-hour reset in case a hard stop comes first. Leave the session open (CLI or desktop app) for it to resume; otherwise type `/feature continue <feature>` yourself. Best in the CLI: its status line (refreshed every minute) is what lets it see usage. Where no status line runs (desktop app, IDE, cloud) it cannot, so it runs until the hard limit and an hourly job picks up after the reset. Every ticket step is saved as a checkpoint (`node scripts/swarm.mjs checkpoints`), so a ticket cut off mid-build is finished from where it stopped, not thrown away. Numbers in `.claude/kit.json` `untilDone`. Test the short "TEST IT YOURSELF" list, then "push it, I authorize" (cloud: "ship it, I authorize"). Vercel deploys from `main`.

**Hands-off feature:** `autogrill: <idea>` (add a short constraint after a comma: `autogrill: CSV export, admins only`). Claude tags the start (`autogrill/<feature>/<time>`), answers every question with your words first, then the repo, then the recommended answer, builds in swarm mode, and ends with a summary: one line per feature or slice, **CHECK THESE CHOICES** (every risky pick: data, sign-in, payments, paid services, security; each took the safest option), new packages, anything that needs you, and the undo (`git reset --hard <tag>`, which you run). Review the code and the build, then "push it, I authorize". Every pick is in the spec under `Decisions (autogrill)`.

**Huge work:** too big for one /deliver run and every question answered: the build is cut straight into slices. Open questions left: /feature charts a wayfinder map in `.scratch/<feature>/map.md` first (decision tickets, not build tickets). **Plan only:** one decision per session with you (`/feature continue <feature>`), then one slice planned per run for you to build. **Automate or autogrill:** Claude answers every decision ticket in this run, one at a time, each in a fresh Opus context, then builds every slice in order, each in its own folder (`.scratch/<feature>--01-<slug>/`), stopping at a blocked one or the run cap. Progress and the mode live in `slices.md`, so a context cleanup, a new session or a usage-limit stop picks up where it left off.

**Bug:** `/fix <what happens, what should happen, where>`. It reproduces the bug and finds the cause, then asks once: automate (proves it with a failing test, fixes the cause, commits, one report at the end) or plan only. `"fix": {"afterDiagnosis": "auto"}` in `.claude/kit.json` skips the question. Bug and feature at once: `/fix` first, then `/feature`.

**Small change or question:** just ask. **Several independent jobs in one message (swarm mode):** they run at the same time. **End of the day:** `/report`. **Another machine:** push on one ("I authorize"), `git pull` on the other.

## 5. Models, swarm and cost

- Each task starts on the tier it needs: Sonnet low (mechanical), Sonnet medium (normal and UI), Opus medium (risky or large), Opus high (risky and unclear), Fable (architecture across modules). One tier up only after an unexpected failure. The run log teaches where each ticket type should start.
- **Swarm mode:** up to 5 tickets (or 5 parts of one big task) at once, each on its own tier and in its own worktree; their work comes home one ticket at a time, checked and committed as you. Tickets that touch shared setup (migrations, packages, config) run alone. Faster, but it spends usage faster: 5 workers at once use your plan's limits about 5 times as fast.
- **Usage guard (swarm):** the status line shows your plan usage and saves it; before each batch /deliver reads it and runs 2 at once from 60% of the 5-hour limit, one at a time from 80% (or 90% of the weekly limit). Where no status line runs (the desktop app, IDEs, cloud sessions; the session start notes which app) it cannot see usage, so it runs 2 at once there; in the CLI it keeps the full number until the status line reports. A worker that stops on a usage limit switches the rest of the run to normal. Numbers in `.claude/kit.json` (`usageGuard`).
- **Doubt review:** tier 3+ and risky tickets get one more Opus review in a fresh context that sees only the diff and the acceptance criteria. It costs one Opus call per risky ticket.
- **Feature review (`kit-review`):** once per feature, 4 agents at standard (2 bug finders on Sonnet, Standards, Spec) or 5 at deep (3 finders on Opus; deep when any ticket was tier 3+ or risky), plus one Opus verifier call. Its rules are `REVIEW.md` and CLAUDE.md as they were when the feature started; edit `REVIEW.md` (nit cap, paths to skip, always-check list) to tune it.
- Haiku only reads (wide searches, logs). Fable not available: Opus xhigh stands in, remembered in `.claude/models.json`. Overloaded models fall back to Opus, then Sonnet.

## 6. What it CAN do

- Take a feature from idea to committed, checked code after one interview, and a bug from report to a committed fix with a test that proves it.
- Check framework code against the official docs for your installed versions, and say what it could not verify.
- Refuse a commit that silences a check (`@ts-ignore`, `eslint-disable`, `as any`, `.skip`, an empty `catch`, strict mode off; Rust `#[allow]`, `#[ignore]`, lints set to allow in Cargo.toml; Python `noqa`, `type: ignore`, `pytest.skip`; Go `nolint`, `t.Skip`) unless the message says why.
- Check any stack: TypeScript/JavaScript, Rust (fmt, clippy with warnings as errors, test, build; Tauri's `src-tauri/` too), Python and Go are found by themselves; anything else runs from `checks` in `.claude/kit.json`. `node scripts/check.mjs --list` shows what this repo runs. A run with nothing to check fails.
- Build several tickets at once in swarm mode, each on the right model.
- Write each check before the code, and refuse to call a ticket done until it passes on the real app.
- Test the tests: mutate the lines each ticket changed and add a test for every mutant the tests missed (Stryker for TypeScript/JavaScript, cargo-mutants for Rust, its own engine for Python, Go, Kotlin and Java). `node scripts/mutate.mjs` shows the score; `"mutation": {"off": true}` in `.claude/kit.json` turns the per-ticket run off.
- Create and maintain its own `verify-<app>` skill that drives your app like a user and keeps evidence.
- Turn a mistake made twice into a lint rule, a test or a learned check.
- Delete comments that only narrate, keep notes (architecture, roadmap, debt, code map, learned rules) and pay down debt.
- Keep you the only author on GitHub, from commit to push to CI.
- Run the same way on the Mac, Windows and in cloud sessions.
- Install what a ticket needs without asking: packages through the package manager's add command after a safety check (`scripts/dep-check.mjs`: the package exists, is widely used, is not brand new or one letter away from a famous name, its license, whether it runs install scripts); tools through Homebrew core, winget, apt (cloud) or the official installers (`scripts/install-tool.mjs`: rustup, uv, bun, deno). The end report lists every new package with its verdict.
- Answer the grill for you when you ask with `autogrill`, with every pick written down and the risky ones listed for you.

## 7. What it CANNOT or WILL NOT do

| It will not | Why | Who does it |
|---|---|---|
| Deploy, promote or roll back on Vercel | Production is yours | You (or Vercel on push to `main`) |
| Push to the live Supabase database or run live migrations | Production data | You apply migration files |
| Push without "I authorize", or force-push ever | Your rule; git's push gate enforces it | You |
| Open or merge pull requests | No-PR workflow | Nobody |
| Read `.env` files or print secrets | Secrets never pass through Claude | You paste keys into forms |
| Commit or push anything not authored by you | You are the only contributor | |
| Use real people's data (beneficiaries, minors) | Privacy | Fake seed data only |
| Rewrite old git history | Needs a force-push | You, with section 11 |
| Work around a guard block | A block is final | Claude stops and tells you |
| Stop a script Claude wrote from doing something the guard cannot see | The guard reads command text | The git hooks, CI and the Mac sandbox are the hard locks |
| Judge looks, wording or feel | Needs a human | You, from the TEST IT YOURSELF list |
| Answer the grill for you unless you say `autogrill` | The interview is where your intent comes from; autogrill guesses it from your words and the repo, so check CHECK THESE CHOICES | You, or autogrill |
| Use sudo, add a package source, or pipe a download into a shell | They change your whole machine or trust code nobody checked | You, always ("I authorize" does not unlock these) |
| Install a package that failed its safety check | Typo-squats and brand-new packages are the usual supply-chain attack | You, or allow it in `.claude/kit.json` `"install": {"allowPackages": ["npm:name"]}` |
| Stop a package's own install script on a global install | `npm i -g`, `cargo install` and the like run outside the Mac sandbox so they can write to your PATH | dep-check warns about install scripts; the end report lists them |
| Stop a second session from opening | The session lock warns and makes /deliver, /feature and /fix wait; it cannot close a session | You close one |
| Give speed numbers from reading code | Only a measurement is a number; code reading gives "potential impact" | `/webperf` with a production build or your Lighthouse report |
| Catch every way to fake green | The floor guard reads the diff with patterns; a determined change can hide | Review, the doubt review and CI |
| Prove the tests are complete | Mutation testing only tries the mutants its engine knows (the built-in engine only swaps operators), and an agent judges which survivors are equivalent | Review sees every "equivalent" reason; you can ask for `/mutation-testing` on any area |
| Guess checks for a stack it does not know (Java, .NET, Swift, Dart...) | `check.mjs` knows package.json, Rust, Python and Go | You or setup name them in `.claude/kit.json` `checks` |
| Drive a Tauri window on the Mac | No WebDriver for the macOS webview | Playwright covers the web part; you check the window |
| Publish a crate or package, or make a GitHub release | Public and permanent | You |

## 8. Automatic checks

| When | What runs |
|---|---|
| Every session start | Sets you as git author; warns about another Claude session on the same folder; in the cloud also installs packages, git hooks and Playwright |
| Every message | Router reminder (with the swarm note when it is on); "I authorize" and setup unlocks |
| Every command and file read Claude does | The guard, including inside wrappers and one-line scripts |
| Every ticket | Check red before the build, green after, fast checks, mutation testing on the changed lines (survivors killed with tests), app evidence for screens, a gate on written criteria; risky ones also the doubt review |
| Every feature | One bug-hunt review of the finished work (`kit-review`): only verified findings; each Important gets a red test and a fix round, Nits and Pre-existing bugs go on the Debt list (`"review": {"per": "ticket"}` in `.claude/kit.json` reviews every ticket instead) |
| Every commit | Format, lint, typecheck or tests for the stack (Husky in JS/TS repos, `.githooks/` elsewhere), secret scan, learned checks, new-dependency check on Claude's commits, author check (AI lines stripped), floor guard |
| Every push | Push gate (Claude needs "I authorize"; every pushed commit must be yours), then all checks |
| Every push on GitHub | CI repeats the checks per stack, plus e2e, `npm audit` or `cargo audit`, and the author check; the ratchet reports |

## 9. Files

| Path | What |
|---|---|
| `CLAUDE.md` | Rules, how code is written, router, learned rules. Protected except `## Learned rules`, where /deliver and /reflect add one rule line at a time |
| `REVIEW.md` | Review rules only: what Important means here, the nit cap (5), what not to report, what to always check, the evidence rule. Read from the feature's start commit; protected (you edit it, or say "I authorize") |
| `.claude/kit.json` | Normal or swarm, the agent limit, the autogrill run cap (also for automate), the answer to the question after the grill and after a bug's diagnosis (`feature.afterGrill`: ask, auto, until-done or plan; `fix.afterDiagnosis`: ask, auto or plan), where an until-done run pauses (`untilDone`: `stopAt5h` 85, `stopAt7d` 90, `weeklyNetAt` 75), extra Homebrew taps and allowed packages, mutation settings (`off`, `max`, `test`, `exclude`), where code review runs (`review.per`: feature, the default, or ticket) (protected) |
| `.claude/memory/` | health.md, codemap.md, runs.log, reflect-proposals.md |
| `.claude/state/` | Local only: open sessions, plan usage, saved reports (protected, never committed) |
| `~/.config/project-setup-kit/` (outside the repo) | Your signed unlocks (`auth/`) and the key that signs them (`unlock.key`, made by itself on your first unlock). Only the prompt hook uses them; the guard blocks every tool from them and the Mac sandbox hides them from Claude's commands. Delete the folder to reset: the next "I authorize" makes a new key |
| `.scratch/<feature>/` | spec.md and issues/NN-*.md (build tickets). For a big feature instead: map.md, issues/ (decision tickets) and slices.md, with each slice in `.scratch/<feature>--NN-<slug>/`. `.scratch/fixes/<date>-<slug>/` for /fix |
| `.claude/skills/` | Matt Pocock's skills, `feature`, `fix`, `deliver`, `kit-review`, `verify-ticket`, `mutation-testing`, `report`, `webperf`, Lauren Tan's verification skills and `reflect`, and `verify-<app>` (all protected except your app's own `verify-<app>`) |
| `.claude/agents/` | 5 worker tiers, the `Explore` scout and the `doubter` (protected; so are `.claude/tools/`, `.claude/output-styles/`, this guide, `skills-lock.json` and `.github/workflows/`) |
| `.claude/hooks/` | guard.js, prompt.js, session.js, statusline.js and unlock.js, their signed-unlock helper (protected) |
| `scripts/` | check, mutate, trash, swarm, push-gate, learned-checks, floor-guard, report, dep-check, install-tool, quality-ratchet, secret-scan, commit-identity (protected) |
| `.trash/` | Deleted files until the next commit, check logs, evidence, swarm patches, the last mutation report |

## 10. When something goes wrong

| Problem | Fix |
|---|---|
| Setup or update says the unlock was lost | Another Claude session on this repo cleared it (kits before v5.1). Pause the other session, then send the command again with `I authorize` at the end |
| "Kit hooks cannot run: Node.js was not found" | Install Node (`brew install node` or the nodejs.org installer), check `which node`, restart `claude`. Until then the guard blocks every tool on purpose |
| "BLOCKED by project guard" on something harmless | Tell Claude to stop; run `/project-setup check`. A wrong block is a bug in the skill |
| "Push gate:" when Claude pushes | You did not say "I authorize" in the last 30 minutes. Say it, or push yourself from your own terminal (a terminal opened inside a Claude Code session counts as Claude) |
| "Unlock NOT saved" after "I authorize" | `~/.config/project-setup-kit` could not be written (owner or permissions). Fix the folder, or delete it, then say "I authorize" again |
| "BLOCKED ... The script ... names a protected file" or "... runs git push" | The guard read the code that command runs. Harmless? Say "I authorize" for that message. Otherwise the block did its job |
| "Push gate:" listing commits by someone else or AI lines | Those commits stay local; fix them with section 11 before pushing |
| "swarm: CONFLICT" | Two workers touched the same lines; /deliver rebuilds that ticket alone. Nothing to do |
| "swarm off: no worktrees" | This session cannot make worktrees; /deliver ran one ticket at a time. Nothing breaks |
| Usage runs out fast in swarm mode | The usage guard drops to normal by itself where the status line runs. Always normal: `/project-setup update normal`, or `/deliver <folder> normal` for one run |
| "Session lock: another Claude session is open" | Close the other session on this folder (or wait until it ends), or say "go anyway". A crashed session stops counting after 3 hours |
| "floor-guard: Commit refused" | The change silences a check or makes a test easier. Claude fixes the code; if it is right on purpose, the commit message gets a `Floor-exception: <rule> <path> - <reason>` line, and the end report and `/report` list it |
| An until-done run did not resume after the reset | The resume job lives only in the session that started it: the app or session was closed, or this app has no scheduler. Or a one-shot resume fired while a limit still blocked Claude (it is then gone). Type `/feature continue <feature>`; it picks up where it stopped |
| "budget: stop (usage unknown ...)" in the CLI | The status line's numbers went stale (older settings without `refreshInterval`, or it stopped running). It checks again in 30 minutes by itself; `/project-setup update` adds the refresh |
| "usage unknown" from the usage guard | No status line numbers here (desktop app, cloud, or a plan that does not send them). Swarm still runs; a usage-limit stop switches to normal |
| "BLOCKED ... before its safety check" | Claude runs `node scripts/dep-check.mjs <eco> <name>` and tries again; nothing to do |
| dep-check FAIL on a package you want | Install it yourself, or say "I authorize" with the install, or add `"<eco>:<name>"` to `.claude/kit.json` `install.allowPackages` |
| "BLOCKED by project guard: sudo" | The command needs your password: run it yourself (the end report says which and why) |
| A tool from a tap or site the kit does not know | Add the tap to `.claude/kit.json` `install.brewTaps` (with "I authorize"), or install it yourself |
| "dep-check: commit refused" | A new dependency in package.json, Cargo.toml, pyproject or go.mod was not checked; Claude checks or swaps it |
| Autogrill picked something you did not want | Change the pick in the spec's `Decisions (autogrill)` and run `/feature` on it again, or undo the whole run: `git reset --hard <tag from the summary>` |
| "Surface: unknown" at session start | Claude Code did not say which app it is; the usage guard plays safe (small batches). Tell Claude the `CLAUDE_CODE_ENTRYPOINT` value it printed so the kit can learn it |
| A learned check fails | The code repeats an old mistake; the message says the fix. To drop a rule: "I authorize", then ask Claude to remove it |
| Fable not available | Automatic: Opus stands in. Back on: `node .claude/tools/apply-models.mjs --fable` |
| Cloud session misses your work or a variable | Push first ("I authorize"); `/project-setup cloud-env` for new variables |
| "Allow Claude to run this command?" | An old `ask` rule in a settings file. Run update (it removes them), then a new session |
| "mutate: the tests fail before any mutation" | The tests are red, so no mutant can be judged. Claude fixes the red first; nothing to do |
| "stryker: no test imports these files" | No test touches the changed code at all; the built-in engine runs instead and every mutant shows as a survivor to kill |
| Mutation testing is slow | The built-in engine reruns the tests once per mutant (60 at most). A faster command goes in `.claude/kit.json` `"mutation": {"test": "<command>"}`; on JS/TS or Rust, setup's Stryker or cargo-mutants is much faster |
| A prompt for an `rm` command | Claude Code always asks for an `rm` built on a variable. Deny it and say "use trash.mjs" |

## 11. GitHub shows only you

New work: the hooks keep every commit yours, and the push gate refuses to send anyone else's. Old history keeps its authors and co-author lines until you rewrite it, and GitHub's contributor list counts them. To clean an existing repo (you run this, once; it rewrites history and needs a force-push):
1. Check: `/project-setup check` lists every author and AI line in the history.
2. Back up: `git clone --mirror <repo url> ../<repo>-backup.git`.
3. Install git-filter-repo (`brew install git-filter-repo` on the Mac, `pip install git-filter-repo` on Windows), then in a fresh clone write `mailmap.txt` with one line per other author: `Your Name <your-noreply-email> <their-email>`.
4. Run: `git filter-repo --mailmap mailmap.txt --message-callback "import re; return re.sub(rb'(?im)^(co-authored-by:.*(claude|anthropic).*|claude-session:.*|.*generated with \[?claude code.*|https://claude\.ai/code/session_\S*)\n?', b'', message)"`
5. Push yourself: `git push --force --all` and `git push --force --tags`. Re-clone on your other machines. GitHub updates the contributor list within a day.
