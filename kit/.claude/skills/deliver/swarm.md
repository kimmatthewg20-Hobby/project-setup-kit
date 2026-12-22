# Deliver: swarm mode

`run status` says `mode swarm` (`"swarm": true` in `.claude/kit.json`). Up to `maxAgents` tickets build at once, each worker in its own git worktree. Worktrees start from HEAD (`worktree.baseRef: head`), so they hold the plan and the earlier tickets.

1. **Batch:** `node .claude/kit/kit.mjs run next --batch <maxAgents>` lists the ready tickets. Keep those whose likely files do not overlap. A ticket that touches shared setup (migrations, `package.json`, lockfile, config, routing, shared types) goes alone, first.
2. **Checks first, in the main folder,** one at a time: write each check, run it red, `run red <NN> --check <file>`.
3. **Dispatch the batch in ONE message:** one Agent call per ticket, `isolation: "worktree"`, foreground. The brief is the normal one plus `WORKTREE: yes` and the check file's full content: the worktree lacks the uncommitted check, so the worker writes it unchanged at the same path.
4. **Bring the work home,** one ticket at a time in number order: `node .claude/kit/kit.mjs swarm collect <worktree> --check <check file>`. It copies the changes in, keeps your check file, removes the worktree.
   It says the worker changed its copy of the check: a finding. A patch that does not apply changes nothing (kept in `.trash/swarm/`): build that ticket again alone.
5. Then **Per ticket** steps 5 to 10 for that ticket in the main folder (green, gate, doubt, fix rounds without a worktree, commit, log) before you collect the next. One commit per ticket.

Trouble:
- A worker stopped by a usage limit: `node .claude/kit/kit.mjs run fail <NN> --rate-limit`. The run switches to normal mode; the rest build one at a time.
- No worktrees (the Agent call rejects `isolation`, or a worktree fails to start): build the batch one at a time and put `swarm off: no worktrees` in the report.
- Leftover worktrees after a crash: `node .claude/kit/kit.mjs swarm list`, then `swarm collect <worktree> --check <file>`, or save its half-done work with `swarm checkpoint <NN> --dir <worktree>` and `swarm drop <worktree>`.

Workers in worktrees run only the typecheck and their own unit tests. e2e, `verify-<app>`, mutation and `check --fast` run in the main folder, one at a time: parallel runs fight over ports and make timing tests flake.
