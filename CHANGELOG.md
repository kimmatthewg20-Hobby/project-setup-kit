# Changelog

## v7.6

Kit failure reports: when something the kit promises does not work, the evidence is written down where it happened, so testing collects the data by itself. Judged against the six standards.

**Reports (effectivity, usability)**
- `kit.mjs bug` writes `.claude/state/kit-reports/<date>-<area>-<what>.md` from a draft in `.trash/tmp/kit-bug.md`: what failed, what the kit says should happen and where, what happened, the exact command and error, the fix tried.
- It adds the kit version (and any kit file that differs from the manifest), OS, Node, git and the repo's commit.
- The same failure again (area, title, first error line) adds a "Seen again" line instead of a new file. `bug --list` lists them; the status line shows `kit reports N`; the daily report lists the new ones.
- A draft file, not quoted arguments: a command or error quoted on the command line can trip the guard (a push, `.env`).

**Written by the kit itself (automation)**
- When the kit CLI crashes, the guard crashes (the call is blocked), `smoke` finds a hook that does not run, or `tools/kit.mjs install` or `update` crashes.
- `rules/kit.md` tells Claude when to write one: an install, hook, guard block on harmless work, sandbox, push gate, kit check or false alarm, CI job, rehearsal, backup, doctor or smoke that fails. The secret scan's block says so too.

**Local and safe (security)**
- `.claude/state/` is already ignored by git and protected from edits: reports never reach GitHub or the secret scans, and only the kit writes them.
- Masked: keys and tokens, JWTs, private keys, passwords in URLs, secret-named settings, flags and environment values; the home folder becomes `~`. Commit hashes and checksums stay.
- Clearing is yours: `bug --clear` and `reports --clear` refuse inside Claude Code.

**Secret scan false alarm fixed (usability)**
- A test database URL in a CI workflow (`.github/workflows/`) whose host is localhost, a loopback IP or a service container no longer blocks the commit. Remote hosts, and the same URL anywhere else, are still blocked.

**Collect (maintainability)**
- `node <KIT>/tools/kit.mjs reports <folder>` finds every repo with reports (4 levels down), one line each; `--full --out <file>` puts every text in one file to bring to the kit repo.

## Earlier versions
- v7.5: one gate (Kim's "I authorize" runs pushes, live commands and live connector tools with no extra click), migrations through CI (rehearsal, backup, apply), a generated policy, `decide`, `guard-stats`, `health`, a lighter guard.
- v7.4: the kit installs and updates inside Claude Code's sandbox (`kit.mjs move`, `sandbox --write`).
- v7.3: build marks: owner per repo and its LICENSE, build IDs and canary words in web builds, signed source proofs, copy search.
- v7.2: hands-free install and update of releases Kim signed with his SSH key; macOS paths fixed.
- v7.1: any agent installs the kit from one pinned line (tag and commit) via INSTALL.md; other agents' pushes refused; skills pinned.
- v7.0: lean rebuild against the six standards: one CLI, doctor, signed unlocks for pushes, manifest, schema, run state in code, benchmark.
- v6.9: signed unlocks kept outside the repo; the guard reads the code a command runs; CLAUDE.md, skills and CI protected.
- v6.8: `kit-review` bug-hunt review per feature; Claude Code's built-in `/code-review` freed.
- v6.7: until done stops before the 5-hour limit and resumes once after the reset; checkpoints per ticket step.
- v6.6: one code review per finished feature instead of one per ticket.
- v6.5: "until done": no run cap, pauses before plan limits, resumes itself.
- v6.4: one question after the grill: automate or plan only.
- v6.3: mutation testing on each ticket's changed lines.
- v6.2: autogrill; installs from official sources with a package safety check.
- v6.1: the hook launcher finds Node, and blocks everything when it cannot.
- v6.0: short SKILL.md plus exact kit files; install by clone; self-updating.
- v5.3: any stack (Rust, Python, Go); `/ship` renamed `/deliver`.
- v5.2: doubt review, floor guard, `/fix`, `/report`, `/webperf`, session lock.
