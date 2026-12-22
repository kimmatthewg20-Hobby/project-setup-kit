# Changelog

## v7.0

A lean rebuild, judged against six standards. Repos on v6.0 or later move over with one `/project-setup`.

**Usability**
- `/project-setup` works out by itself whether a repo needs setup, an update or a check. Setup asks three questions at most; an update runs once, not twice.
- `doctor` prints PASS or FIX lines, each FIX with the command that fixes it. One 14 KB guide replaces four overlapping documents (135 KB).
- Every guard block names a rule id and is logged in `.claude/state/guard.log`. The status line shows when an unlock is live.

**Security**
- A push needs your own typed "I authorize" and your click on Claude Code's prompt, as a plain `git push`. Pasted, scheduled or relayed text never unlocks.
- The guard reads through quoting tricks and npm scripts, keeps `gh` read-only, and refuses global installs, docker and every live database or deploy command it knows.
- Database connectors lose their write tools; `.env` files are unreadable everywhere. A new data check runs on each commit: row level security, no server secrets in browser code, read-only connectors.
- The installer refuses a downgrade and settings it cannot read. App CI actions are pinned and gain a secret scan.

**Maintainability**
- One CLI in each repo (`node .claude/kit/kit.mjs`); stack facts in one table, every number in `defaults.json`, `kit.json` checked against a schema.
- A manifest of file hashes lets update and doctor see drift. Unit tests, a data-driven guard suite and kit CI cover every command. The quality ratchet and model tiers are gone.

**Expandability**
- A new stack is a table entry plus the files the stacks.mjs header lists, a new command one module, a new setting one schema entry (the guide's table regenerates). Migrations are tested code keyed on what a repo has.

**Automation**
- /deliver's ticket state lives in code (`run`). A Stop hook keeps a run going while a ticket is next; crashes and limit stops are logged.
- Claude Code's own auto-continue handles the 5-hour limit; an until-done run waits for the weekly reset by itself. Swarm workers see unpushed commits.

**Effectivity**
- Less text loaded per session and per run. Mutation testing, doubt review and code review are switchable per stage (`stages`), with caps on fix loops (`loops`).
- A benchmark (`bench/`: a seed app, 10 tickets, a scorer) measures the kit on a real Mac run.

## Earlier versions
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
