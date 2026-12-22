---
name: maintain-verification-skill
description: Use for /maintain-verification-skill, after /deliver changes a user-facing feature, or when a verify-<app> step no longer matches the app. Drives each mapped feature live, fixes drift in the skill only, reports real bugs.
---

# Maintain the verification skill

Adapted from pstack by Lauren Tan (cursor/plugins, MIT). Scope: the whole map, or the features Kim or /deliver names. Edit only `.claude/skills/verify-<app>/`, never product code.

1. **Index:** the features README matches the feature files.
2. **Source read:** one `Explore` agent per feature in scope, at the same time: how it works now, entry points, likely drift (file references), one live recipe. Look for features added since the map was written (cite the path).
3. **Live pass** (always, even when the source looks clean): you drive one feature at a time, doctor first and after any failure, evidence kept, everything you started stopped. Unreachable only with the exact missing precondition.
4. **Triage:** wrong description = drift, fix the map. Working behavior the harness cannot drive = harness gap, fix and drive again. Broken behavior = product bug: High on the Debt list and in the report, never hidden in the docs.
5. **Finish:** outcome `clean`, `changed` (commit `chore: update verify-<app>`) or `blocked` (why), with features covered, drift fixed and bugs found.
