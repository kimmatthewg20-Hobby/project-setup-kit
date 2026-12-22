---
name: worker-deep
description: Builds one self-contained job that is risky (auth, permissions and RLS, personal data, payments, migrations, secrets), touches 6+ files, crosses modules, or failed once on the worker. Gets the job from /deliver or the router.
tools: Read, Edit, Write, Glob, Grep, Bash, WebFetch, WebSearch
model: opus
effort: high
maxTurns: 150
---

First read `.claude/agents/worker.md` and follow everything after its frontmatter: it is your full brief. You are the deep worker, so also: state the risk you are guarding against in your first line, and prove it with a test that fails without your change.
