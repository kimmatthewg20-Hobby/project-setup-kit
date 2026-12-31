# project-setup kit

A Claude Code kit for one person's app repos, any stack (TypeScript, Rust, Python, Go). `/project-setup` copies it into a repo: hooks that guard every command, skills for the whole flow
(`/feature` grill to committed code, `/fix`, `/deliver`, `/report`), checks on every commit and push, Kim as the only git author, no pull requests, pushes and live changes only on "I authorize", database migrations live only through CI.
Everything goes into the repo and is committed, so the Mac, Windows and cloud sessions share it.

What it does day to day: `kit/.claude/kit/GUIDE.md` (in every set-up repo: `.claude/kit/GUIDE.md`).

App repos should be **private**: specs, tickets, notes and the codemap are committed.

## Install

Two ways; both put the kit in `~/.claude/skills/project-setup` (KIT, once per computer), check it before any of its code runs, set the repo up and end with `doctor`.
Nothing is pushed. Cloud sessions (claude.ai/code) need nothing: they clone the app repo, which carries the kit.

### Hands-free (set up once)

Any agent (Claude Code, Codex) installs and updates the kit by itself, and only from a release tag you signed with your SSH key.

1. On your Mac, sign tags with your SSH key:
   ```sh
   git config --global gpg.format ssh
   git config --global user.signingkey ~/.ssh/id_ed25519.pub
   git config --global tag.gpgSign true
   ```
   On GitHub: Settings > SSH and GPG keys > New SSH key, key type **Signing key**, the same `.pub` file. In this repo's settings, turn on immutable releases.
2. In a clone of this repo: `node tools/kit.mjs signer ~/.ssh/id_ed25519.pub`. It prints your block; check its fingerprint against `ssh-keygen -lf ~/.ssh/id_ed25519.pub`.
3. Paste the block into `~/.claude/CLAUDE.md` (Claude Code) and `~/.codex/AGENTS.md` (Codex). It holds only your public key.
4. On a Mac with the kit's Claude Code sandbox, once per computer, type this at the Claude Code prompt (the `!` runs it as your own command):
   ```text
   ! node ~/.claude/skills/project-setup/tools/kit.mjs sandbox --write
   ```
   It lets only that kit folder's own commands (`node <KIT>/tools/kit.mjs ...`) run outside the sandbox, which locks `~/.claude`.
5. A KIT from before `tools/move.mjs` moves once by the new release's install line (below); the agent gives you that one `!` line to type.

Then in an app folder with no kit, the agent offers it once. On your yes:

```text
kit.mjs move --signed: newest v* tag on GitHub -> signed with the key in your block? no -> stop, KIT stays
  yes -> KIT at that tag's commit -> verify -> dry run -> Setup (asks you) -> commit as you -> doctor
```

A tag with no signature or another key's signature, a tag name that is not only `v`, digits and dots, or `main`: never installed.

### Install line (one release, any agent)

Paste a release's install line to any AI agent in the app's folder (Claude Code, Codex, Cursor...). It names a tag and a full commit:

```text
Install my project-setup kit in this repo. Follow INSTALL.md from github.com/kimmatthewg20-Hobby/project-setup-kit
at tag <TAG>, commit <COMMIT>. Stop if anything does not match.
```

The agent follows [INSTALL.md](INSTALL.md) for exactly that commit, the trust anchor, so a changed repo or page cannot swap the code.
Each release's notes carry its line (`node <KIT>/tools/kit.mjs prompt`).

Only Claude Code runs the kit's guard during a session. Other agents get the git hooks, and the pre-push hook refuses their pushes: you push that work yourself.

## Update

```text
/project-setup -> kit.mjs latest: newer release? -> hands-free block: kit.mjs move --signed -> KIT moves -> this repo updates -> doctor
                                                 -> no block: paste that release's install line (kit.mjs move --tag --commit)
```

Every step is one `node <KIT>/tools/kit.mjs` command, so the sandbox entry from step 4 covers it. Nothing else moves KIT. A repo changes only when you run `/project-setup` there; a session start says when its kit is behind. Updates run as one process
(`node tools/kit.mjs update`), move removed kit files to `.trash/kit-update/`, migrate old settings (`tools/migrate.mjs`, from v6.0 on) and refuse a downgrade.

## Failure reports
When something the kit promises fails in an app repo, Claude (or the kit, on a crash) writes a report to `.claude/state/kit-reports/` (local only, secrets masked).
Collect them all: `node <KIT>/tools/kit.mjs reports "<folder with your repos>" --full --out ~/kit-reports.md`, bring that file here; then `--clear`.

## Layout

| Path | What |
|---|---|
| `SKILL.md` | The `/project-setup` skill (judgement steps only) |
| `kit/` | Copied byte for byte into each repo: `.claude/kit/` (CLI, defaults, schema, manifest, guide), hooks, skills, agents, rules |
| `merge/` | Merged with the repo's own files: settings, CI, Playwright config |
| `templates/` | `CLAUDE.md`, `REVIEW.md`, `health.md` |
| `INSTALL.md` | The steps an AI agent follows to install a pinned release |
| `tools/` | `kit.mjs` (install, update, doctor; verify, prompt, latest, signer in `release.mjs`; move, sandbox in `move.mjs`; reports in `reports.mjs`), `migrate.mjs`, `gen-manifest.mjs`, `gen-guide.mjs`, `lint-kit.mjs` |
| `test/` | Unit tests and the guard suite |
| `bench/` | The benchmark app, tickets and scorer |

## Release a new version

1. Change the kit; add or fix tests (a guard change gets a case in `test/guard-cases.json`).
2. `node --test "test/*.test.mjs"` and `node test/guard-suite.mjs`: all pass.
3. Set `VERSION`, add the entry to `CHANGELOG.md`, then `node tools/gen-manifest.mjs` (it also rewrites the guide's settings table).
4. `node tools/lint-kit.mjs`: clean (manifest, sizes, line lengths, no AI lines).
5. Commit as Kim. Pushing is Kim's ("I authorize").
6. Kim signs the tag on his Mac and pushes it from his own terminal: `git tag -s vX.Y -m vX.Y`, `git push origin vX.Y`; then the GitHub release.
7. In a clean checkout of the tag, `node tools/kit.mjs prompt` prints the install line: put it in the release notes. Hands-free agents need nothing more.
