---
name: report
description: Use for /report (last 24 hours), /report week, or when Kim asks what happened today or this week. Shows what shipped, what is blocked, how the debt moved and what waits for Kim. Read-only.
allowed-tools: Bash Read
---

# Report

1. `node .claude/kit/kit.mjs report` (`/report week`: `--days 7`; `--days <n>`; `--save` when Kim wants it kept).
2. Show the page exactly as printed; do not retell it.
3. Then at most three lines under **Next:** the blocked ticket to unblock first, the top High debt item as a ticket idea, and "push it, I authorize" when commits wait.

Read-only: never commit or edit anything from here.
