---
name: create-verification-skill
description: Use for /create-verification-skill, when /deliver or setup finds no verify-<app> skill, or when Kim wants a repeatable way to prove the app works. Writes verify-<app> and a feature map, then runs it once.
---

# Create a verification skill

Adapted from pstack by Lauren Tan (cursor/plugins, MIT). Tests prove code paths; this proves the real app does what a user expects. Write for the next agent, who reads it cold mid-ticket.

## 1. Interview the repo, not Kim
Ask Kim only what the code cannot show.
- **Surface:** what a user touches (web UI, API, CLI); the main one first.
- **Launch:** the repo's dev command, port, local database (`supabase start`, migrations, seed), the env files Playwright loads, the dev test account.
- **Drive:** the existing harness first (Playwright config, helpers, sign-in fixture); stable handles only (roles, labels, test ids, routes).
  A CLI: build once, run the binary with args and stdin in a temp dir. A Tauri app: Playwright on the web part with `invoke` mocked; the native window is a TEST IT YOURSELF item.
- **Observe:** screenshots, response bodies, stdout, exit code, output files, and the database rows a feature changes (local stack, read-only).
- **Isolate:** can two instances run at once? If not, refuse to drive one someone else uses.
The app does not build or start: fix that first, or report it exactly.

## 2. Write `.claude/skills/verify-<app>/SKILL.md`
Frontmatter `name: verify-<app>` and a description naming the app, the surface and when to use it. Sections, all from what step 1 found:
- **Launch:** exact commands from an empty local database to a usable state, and how to tell it is ready.
- **Doctor:** one read-only check (right build, port owned by this run, database up, test account signs in). Run it first and after anything surprising.
- **Drive:** the real user path with real selectors and routes; never internal setters, test-only endpoints or direct database writes.
- **Evidence:** the action, the screen and the side effect, in `.trash/evidence/<ticket or feature>/`.
- **Cleanup:** stop only what this run started, never by process name. Evidence survives.
- **Helpers:** scripts live in the skill folder, run as `node .claude/skills/verify-<app>/<name>.mjs`.

## 3. Seed the feature map
`.claude/skills/verify-<app>/features/README.md` (index) plus one file per main feature (the top 3-5): **Sub-features**, **How a user gets to it**, **Driving it**, **Gotchas**. A precondition the seed data lacks is a reported failure and a Gotcha, never a weaker journey.

## 4. Prove it, then hand over
Run it once end to end: launch, doctor, drive one feature, capture evidence, clean up, confirm the evidence is still there. A skill that never ran is a draft. Fake data, local database only. Commit the folder as `chore: verify-<app> skill` and tell Kim in two lines what it covers.
