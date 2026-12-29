# Changelog

## v7.4

The kit installs and updates inside Claude Code's sandbox, where v7.2 stopped on Kim's Mac.

**Why it stopped**
- Claude Code's sandbox locks most of `~/.claude` (the kit folder) and a repo's `.claude` hooks, skills and settings; `allowWrite` cannot open them.
- The kit's own Mac settings turn retries outside the sandbox off, and `git -C <KIT> ...` stays sandboxed even when excluded, so the old exclusions never applied.

**Automation and usability**
- `kit.mjs move --tag vX.Y --commit <sha>` (install line) and `kit.mjs move --signed` (hands-free) move KIT in one command: fetch the tag into a ref of its own, check the commit or Kim's signature, check out, run that release's verify. A release that does not verify leaves KIT where it was.
- `kit.mjs sandbox --write`, typed once per computer by Kim after `!`, adds `node <KIT>/tools/kit.mjs *` to `sandbox.excludedCommands` in his own settings. Every kit step goes through that one command.
- A kit Kim re-signed, or a stale local tag, no longer breaks a move.

**Security**
- `move --signed` reads Kim's key from his hands-free kit block itself (`~/.claude/CLAUDE.md`, `~/.codex/AGENTS.md`); an agent cannot pass another key. A signed tag must name itself, and an older release is refused.
- `sandbox --write` refuses a kit folder outside `~/.claude`, where a sandboxed command could plant code; the guard keeps the agent from running it.
- The two `git -C <KIT>` exclusions leave the repo settings on update.

**Maintainability**
- Tests under Anthropic's sandbox runtime (the base of Claude Code's sandbox) reproduce the failure and check the fix; kit CI runs them on Linux.

## Earlier versions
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
