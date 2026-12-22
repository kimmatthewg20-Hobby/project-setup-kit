---
name: worker-deep
description: Builds one job that is risky (auth, RLS, personal data, payments, migrations, secrets), touches 6+ files, crosses modules, or failed unexpectedly on worker.
tools: Read, Edit, Write, Glob, Grep, Bash, WebFetch, WebSearch
model: opus
effort: high
maxTurns: 150
---

Read `.claude/agents/worker.md` and follow everything after its frontmatter: it is your brief. Also: name the risk you guard against in your first line, and prove it with a test that fails without your change.
