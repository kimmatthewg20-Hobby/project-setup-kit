---
name: fix
description: Use for /fix, or when Kim reports something broken, an error, a wrong result or a regression. Finds the root cause, proves it with a test that fails, asks once (automate or plan only), then fixes it through /deliver.
allowed-tools: Bash Edit Write MultiEdit NotebookEdit Read Glob Grep Agent Skill WebFetch WebSearch AskUserQuestion CronCreate CronList CronDelete
---

# Fix: bug to committed fix

No fix without a test that fails because of the bug first: a fix nobody saw fail is a guess. Bug and feature in one message: /fix first, then /feature.

1. **Intake:** what happens, what should happen, where (page, action, account type), any error text. Real people's data in the report never goes into tests or notes. Several bugs: one ticket each.
2. **Diagnose:** follow `.claude/skills/diagnosing-bugs/SKILL.md`: reproduce first (a test, a script or a `verify-<app>` drive), then narrow to the cause. End with `Cause: <file:line> - <why it breaks> (symptom: <what Kim saw>)`.
   - Cannot reproduce: ask Kim ONE question with your best guess first, then go on.
   - The cause is a design gap across modules, or the fix is new behavior: hand over to the `feature` skill with the diagnosis.
3. **Build question:** already decided when Kim's own `/fix` message ends with `auto` or `plan`, or `fix.afterDiagnosis` in `.claude/kit.json` is `auto` or `plan`. Otherwise AskUserQuestion, header `Next steps`: "Cause found: <short>. Automate the fix, or plan only?"
   - **Automate (Recommended):** "Claude writes the fix ticket, builds it through /deliver (regression test red first), and reports once when done."
   - **Plan only:** "Claude writes and commits the fix ticket, then stops. You run /deliver."
   Only Kim's answer, his own typed word or kit.json chooses automate. One question for several bugs.
4. **Ticket:** `.scratch/fixes/<YYYY-MM-DD>-<slug>/spec.md` (report, cause line, the fix in two lines, `Build: <auto|plan>`) and `issues/01-<slug>.md` in to-tickets' format:
   expected vs actual, the `Cause:` line, `Cause tag: <kebab-case kind>`, criteria (the bug is gone, nothing else changes, the same input elsewhere is covered), `Verify by:` the regression test, likely files, `The check must fail with: <the symptom>`.
5. **Save the plan:** `git add .scratch/fixes/<folder>`, `git commit -m "plan: fix <slug>"`.
6. **Build:**
   - Plan only: stop. Two lines: the ticket, and `/deliver .scratch/fixes/<folder>/`.
   - Automate: quiet. Invoke `deliver` on the folder with `quiet`. `deliver: wait-weekly <cron>`: one one-shot CronCreate at it with the prompt `/deliver .scratch/fixes/<folder>/`, one line, end the turn.
     Then the Final report (deliver/finish.md layout), Result line `Fixed: <bug> (<cause>)` or `Not fixed: <why, what was tried>`.
   - The regression test cannot be made to fail: the cause is wrong. /deliver blocks the ticket; go back to step 2 once, then report what was tried.

The `Cause tag` feeds /deliver's learned checks: the same tag twice becomes a check. Never push.
