# Changelog

## v7.5

One gate instead of a wall and a click, migrations through CI, a lighter guard. Judged against the six standards.

**The one gate (usability, automation)**
- Kim's own typed "I authorize" lets a plain `git push`, a live command (deploys, live databases, publish, docker) or a live connector tool (SQL, migrations, deploys, branches, deletes) run with no extra click, until his next message.
- Without it they are blocked. Every pass is logged as `allow:<id>`.
- They left the native ask and deny lists (a hook's allow never lifts those); the guard's matcher routes them. `update` drops the old push ask rule and the moved denies.
- Still denied after "I authorize": money, credentials, secrets, DNS, protection bypass, project deletes, GitHub repo writes (connector, `gh`, the API by curl), `rustup run`.

**Database path (security, effectivity)**
- Mac first: local Supabase in Docker; `kit.mjs db rehearse` resets it (with a backup: up to the backup's newest migration, then the backup, then the pending migrations; foreign keys to `auth` go in NOT VALID), runs `supabase test db`. Local URLs only.
- Cloud: `db pglite` runs every migration on PGlite with Supabase's roles, auth and storage stubbed; cloud sessions in a repo with a database push a work branch only.
- App CI: `db-rehearsal` on every push (fresh Supabase, newest nightly backup when its key is a secret), `db-apply` on main (backup artifact, then `supabase db push`), `deploy-health` (`kit.mjs health`, rollback on failure).
- Supabase CLI pinned to 3.8.0 in CI (v4 drops `--db-url`); `supabase ... --remote` counts as live.

**Clearer rules (maintainability)**
- `.claude/rules/kit.md` carries an Always / Ask first / Never policy generated from settings.json and danger.mjs; lint fails when it drifts.
- `kit.mjs decide` logs each choice made without Kim; the report and the final report show them. `kit.mjs guard-stats` counts what the guard blocks and lets through.

**Lighter guard**
- Removed what Claude Code enforces itself: the guard on Read, Grep and Glob, recursive grep, `rm` of / or ~, the PowerShell check, sudo, brew upgrade and uninstall; `.env` reads are denied by name, so `.env.example` stays readable.
- The guard blocks when it fails or times out (`onFailure: block`). Plain `rm` commands joined by `&&` or `;` go to the trash as one call.

## Earlier versions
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
