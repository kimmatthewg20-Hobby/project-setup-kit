# Changelog

## v7.3

Build marks: each repo says who owns the app, and each web build carries marks that show where a copy came from.

**Usability**
- `/project-setup` asks one more question: Kim's own app, or work for an employer. The answer goes into `.claude/kit.json` `marks` and sets the LICENSE (a reading, not legal advice).
- `kit.mjs marks init` writes the LICENSE for that owner; a web app also gets TERMS.md and robots.txt AI rules. It never overwrites, and prints the footer line, headers and the Vercel AI bot firewall command.

**Security**
- `marks stamp` (the web build's `postbuild`) puts a build ID, and with Kim's marks key a made-up canary word, in each HTML, JS and CSS file. `--for <office>` marks one office's copy. It never fails a build.
- `marks verify` tells whether a found copy is one of these builds; `marks find` searches public GitHub code for recent builds' words (report only).
- `marks sign` writes a proof of HEAD's source, signed with Kim's SSH key and dated with OpenTimestamps when its client is installed.
- Setup's public-repo warning adds that GitHub's terms let it train AI on public repos.

**Maintainability**
- IDs and words come from the commit and the key, so they can be checked later with no list. `doctor` shows whether marks are on and the LICENSE is there.
- Size caps raised for the new command, its schema keys and guide section (lint-kit comments say why).

## Earlier versions
- v7.2: hands-free install and update of releases Kim signed with his SSH key.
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
