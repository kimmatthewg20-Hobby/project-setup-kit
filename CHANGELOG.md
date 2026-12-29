# Changelog

## v7.2

Hands-free: an agent installs or updates the kit by itself, and only a release Kim signed with his SSH key.

**Automation and usability**
- Kim's hands-free kit block, pasted once into `~/.claude/CLAUDE.md` and `~/.codex/AGENTS.md`, has an agent find the newest release tag, check its signature, and then follow `INSTALL.md`. `/project-setup` Step 0 follows the block when a newer release is out. No install line per release.
- `kit.mjs signer <key.pub>` prints that block with Kim's public key and its fingerprint; it refuses a private key.

**Security**
- The trust anchor is Kim's public key in his own global instructions. `kit.mjs verify --tag vX.Y --signers FILE` checks the tag is annotated and signed by that key under the `kit-release` name.
  A plain tag, another key or another name is a STOP. With a commit, the whole check also needs the signature.
- The check runs `ssh-keygen` itself, whatever signing program Kim's git config names.
- The block takes only tag names made of `v`, digits and dots, so a crafted tag name never reaches a shell; `verify` refuses any other name too.

**Maintainability**
- On a Mac, `kit.mjs` and swarm compare real paths (`/var` is `/private/var`), so a kit folder or worktree under a symlink works (the cause of kit CI's macOS failures).
- Kit and test commits made in tests never sign, whatever the machine's git config says.

## Earlier versions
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
