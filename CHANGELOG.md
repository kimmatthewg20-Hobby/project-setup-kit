# Changelog

## v7.1

Any AI agent can install the kit from one line, and only the release Kim names.

**Usability**
- `INSTALL.md`: the steps any agent (Claude Code, Codex, Cursor, Gemini CLI) follows in an app folder, ending with `doctor`. Kim pastes one install line per release.
- `kit.mjs prompt` prints that line; `kit.mjs latest` says when a newer release is out.

**Security**
- Pinned releases: the kit folder no longer pulls `main`. It moves only to the tag and full commit in Kim's own message, checked by `git rev-parse HEAD` and `kit.mjs verify` (clean folder, Kim's repo, tag, every file against the manifest, GitHub's release record when `gh` is there).
- The pre-push hook refuses a push from another coding agent (Codex, Cursor, Gemini CLI...): no "I authorize" exists there, so Kim pushes that work himself.
- The guard checks each command in a chain that runs the kit installer: a read-only run no longer frees the rest.
- Matt Pocock's skills and the skills CLI are pinned to a commit and a version.
- From v7.0.1: "I authorize" counts only in Kim's own unquoted words; the guard suite's push-gate helper keeps the variables a case sets.

**Maintainability and automation**
- `setup-pre-commit` left Matt Pocock's skills (Dec 14): Setup sets up Husky, lint-staged and Prettier itself; update removes the old skill.
- Kit CI installs the kit from the pushed commit the way an agent does: verify, a dry run that writes nothing, install, a second install that changes nothing, doctor.
- On a Mac, `kit.mjs` and swarm compare real paths (`/var` is `/private/var`), so a kit folder or worktree under a symlink works; kit CI's macOS job passes.

## Earlier versions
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
