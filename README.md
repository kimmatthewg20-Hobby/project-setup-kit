# project-setup kit

A Claude Code kit for one person's app repos, any stack (TypeScript, Rust, Python, Go). `/project-setup` copies it into a repo: hooks that guard every command, skills for the whole flow
(`/feature` grill to committed code, `/fix`, `/deliver`, `/report`), checks on every commit and push, Kim as the only git author, no pull requests, pushes only on "I authorize".
Everything goes into the repo and is committed, so the Mac, Windows and cloud sessions share it.

What it does day to day: `kit/.claude/kit/GUIDE.md` (in every set-up repo: `.claude/kit/GUIDE.md`).

App repos should be **private**: specs, tickets, notes and the codemap are committed.

## Install

Paste a release's install line to any AI agent in the app's folder (Claude Code, Codex, Cursor...). It names a tag and a full commit:

```text
Install my project-setup kit in this repo. Follow INSTALL.md from github.com/kimmatthewg20-Hobby/project-setup-kit
at tag <TAG>, commit <COMMIT>. Stop if anything does not match.
```

The agent follows [INSTALL.md](INSTALL.md): it clones exactly that commit to `~/.claude/skills/project-setup` (once per computer), checks it, shows a dry run,
sets the repo up and ends with `doctor`. The commit in your message is the trust anchor, so a changed repo or page cannot swap the code. Each release's notes carry its line
(`node <KIT>/tools/kit.mjs prompt`). Cloud sessions (claude.ai/code) need nothing: they clone the app repo, which carries the kit.

**Hands-free:** paste the block that `node <KIT>/tools/kit.mjs signer ~/.ssh/id_ed25519.pub` prints into `~/.claude/CLAUDE.md` and `~/.codex/AGENTS.md`, once.
Then an agent offers the kit in a repo without it, and takes only your newest release tag signed with that key (steps: INSTALL.md, "For Kim: hands-free").

Only Claude Code runs the kit's guard during a session. Other agents get the git hooks, and the pre-push hook refuses their pushes: you push that work yourself.

## Update

`/project-setup` says when a newer release tag is out (`kit.mjs latest`). With your hands-free block it moves the kit to that release once the signature checks out;
without it, you paste that release's install line. Nothing else moves the kit.
A repo changes only when you run `/project-setup` there; a session start says when its kit is behind. Updates run as one process (`node tools/kit.mjs update`),
move removed kit files to `.trash/kit-update/`, migrate old settings (`tools/migrate.mjs`, from v6.0 on) and refuse a downgrade.

## Layout

| Path | What |
|---|---|
| `SKILL.md` | The `/project-setup` skill (judgement steps only) |
| `kit/` | Copied byte for byte into each repo: `.claude/kit/` (CLI, defaults, schema, manifest, guide), hooks, skills, agents, rules |
| `merge/` | Merged with the repo's own files: settings, CI, Playwright config |
| `templates/` | `CLAUDE.md`, `REVIEW.md`, `health.md` |
| `INSTALL.md` | The steps an AI agent follows to install a pinned release |
| `tools/` | `kit.mjs` (install, update, doctor; verify, prompt, latest in `release.mjs`), `migrate.mjs`, `gen-manifest.mjs`, `gen-guide.mjs`, `lint-kit.mjs` |
| `test/` | Unit tests and the guard suite |
| `bench/` | The benchmark app, tickets and scorer |

## Release a new version

1. Change the kit; add or fix tests (a guard change gets a case in `test/guard-cases.json`).
2. `node --test "test/*.test.mjs"` and `node test/guard-suite.mjs`: all pass.
3. Set `VERSION`, add the entry to `CHANGELOG.md`, then `node tools/gen-manifest.mjs` (it also rewrites the guide's settings table).
4. `node tools/lint-kit.mjs`: clean (manifest, sizes, line lengths, no AI lines).
5. Commit as Kim. Pushing and tagging `vX.Y` are Kim's: a signed tag (`git tag -s`), immutable releases on in the repo settings.
6. In a clean checkout of the tag, `node tools/kit.mjs prompt` prints the install line: put it in the release notes.
