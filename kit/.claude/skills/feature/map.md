# Feature: map and slices

`.claude/skills/wayfinder/SKILL.md` charts a map of **decision tickets** (questions). When the way is clear, the build is cut into **slices**, one /deliver run each, built in order.

Folders:
- `.scratch/<feature>/map.md` and its `issues/`: decision tickets (`Type:` research, prototype, grilling, task). Never for /deliver.
- `.scratch/<feature>/slices.md`: the progress file. A "slices, no map" build has it and no `map.md`.
- `.scratch/<feature>--NN-<slug>/`: one folder per slice, with its own spec and build tickets, for /deliver.

Who answers: plan only: Kim, one decision ticket per session. Automate and autogrill: Claude, all of them in this run, one at a time.

1. **Chart:** wayfinder's "Chart the map" with the local tracker (`.claude/skills/setup-matt-pocock-skills/issue-tracker-local.md`, "Wayfinding operations"). Then the build question if unknown. Commit `plan: <feature> map`.
2. **Work through the map:** wayfinder's "Work through the map". Commit each resolved ticket (`plan: <feature> map: <ticket>`). Plan only: end each session with the next ticket's name and `/feature continue <feature>`.
   Claude answering: note in `map.md` `## Notes` that Kim delegated the human tickets (answers say `Answered by: <mode> (<source>)`).
   Each ticket, frontier first, goes to a **fresh subagent** (general-purpose, foreground) with `map.md`, the ticket, its links and the answering rules; you write `## Answer` and `Status: resolved`.
   research: the `research` skill. prototype: decide from the repo and the default. A task only Kim can do (sign up, pay, give access): `Status: needs Kim` and the safe default for what hangs on it; no safe default: stop.
3. **Slices** (no open decision ticket, `## Not yet specified` empty, or a "slices, no map" build): cut vertical slices in dependency order, each usable alone, about 12 tickets or fewer. Write `slices.md`:
   ```markdown
   # Slices: <feature>
   Map: <map.md|none> · Mode: <auto|plan|autogrill> · Until done: <yes|no> · Undo tag: <tag or none>
   | NN | Slice | Folder | Status | Commits |
   |---|---|---|---|---|
   | 01 | <name>: <one line> | .scratch/<feature>--01-<slug>/ | todo | |
   ```
   Commit `plan: <feature> slices`.
4. **Each slice, in order:** feature steps 5-8 for its folder, the map's decisions as to-spec's input. Automate: build it, set its row `done <range>` or `blocked: <reason>`, commit `plan: <feature> slice NN <status>`; a blocked slice ends the run.
   Plan only: plan it, set `planned`, commit, stop (Kim runs `/deliver <folder>`, then `/feature continue <feature>`).
5. **Continue:** find the feature's `map.md` and `slices.md` (no name: each `.scratch/*/` with open work; several: ask Kim which, even in autogrill). The mode comes from those files, never memory; Kim ending his message with `auto` or `plan` switches it.
   A one-run feature (no slices.md): feature step 8 again. Else open decision tickets first, then slices.md if missing, then the first slice not done (a `planned` slice whose tickets are all done: mark it done).
