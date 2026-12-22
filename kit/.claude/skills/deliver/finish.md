# Deliver: finish

`run next` prints `FINISH <step>`: do it, then `node .claude/kit/kit.mjs run finish <step>`, also when skipped. `<start>` = the start commit in `run status`. No code committed: skip 1, 2 and 4.

1. **Mutation** (`stages.mutation` = feature): `node .claude/kit/kit.mjs mutate --base <start>`. Exit 1: report it. Survivors: note each source file's `git hash-object`; a kill round on `worker`:
   ```
   JOB: kill mutants - add or sharpen tests only
   Survivors: <SURVIVED and NOCOVER lines, verbatim>
   Follow .claude/skills/mutation-testing/SKILL.md, "Kill the survivors".
   ```
   Rerun mutate, `check --fast`. A changed source hash: BLOCKER `bent-code-for-mutant`, `git checkout -- <file>`, redo. At most 2 rounds; a survivor left with no reason: MAJOR `weak-test`. Commit `test: kill mutants (<feature>)`.
2. **Review** (`stages.review` = feature): `.claude/skills/kit-review/SKILL.md` on `<start>..HEAD`, `deep` if a ticket ran on `worker-deep` or was doubted, else `standard`.
   Each 🔴 Important (or group in one area): a fix round on its worker, `JOB: review fixes for <feature>`, findings verbatim, red test as `Verify file`. Rerun it, touched checks, `check --fast`; commit `review: <tags> (<feature>)`.
   At most `loops.reviewRounds`; still open: High Debt + Needs Kim.
3. **Debt list** (`.claude/memory/health.md`): worker `Shortcuts:`, unfixed MINORs, Nits, Pre-existing (what, where, High/Med/Low). Mark paid-off items done.
4. **Codemap** (3+ tickets): `Explore` reads `git diff --stat <start>..HEAD` and the changed files: a line per new or changed module (what, where, entry). Merge into `.claude/memory/codemap.md` (<150 lines).
5. **Learned checks.** A repeat (same tag twice in `.claude/memory/runs.log`, one `Cause tag` on 2+ tickets, a check failing the same way twice, Kim correcting it twice): fix it highest first: types, lint rule, test, last a learned check:
   `node .claude/kit/kit.mjs learned --add '{"id":"<tag>","why":"<what went wrong twice>","files":["<glob>"],"pattern":"<regex>","message":"<the fix>"}'` (old hits: fix them or add `--grandfather`).
   `check --fast` green; commit `chore: learned check <tag>`; add a CLAUDE.md `## Learned rules` line naming it. A ticket type moved to `worker-deep` in over half of 4+ tickets: add `Start <type> tickets on worker-deep.`
6. **Verify map and reflect:** a user-facing feature changed and `verify-<app>` exists: `.claude/skills/maintain-verification-skill/SKILL.md`. A ticket took 2+ fix rounds or got blocked: `.claude/skills/reflect/SKILL.md`.
7. **Save:** the Final report to `<folder>/report.md`; built-where, decisions, traps to `docs/agents/notes.md` by area. `git add` `.claude/memory`, the folder, CLAUDE.md, the notes; commit `chore: update project notes (<feature>)`.
8. `run next` says `DONE` or `BLOCKED`: show the report. Quiet: last line only `deliver: <done|blocked> <n>/<m> tickets, report <path>`.

## Final report (/feature, /fix, /deliver)

1. **Result**: `Built: <what>, <n> tickets, all checks green.` or `Stopped: <ticket or slice> blocked (<reason>); <not built>.`
2. Per ticket: id, title, worker (→ worker-deep), rounds, mutation before → after, doubt findings, commit or `blocked: <reason verbatim>`. Review line: level, Important fixed/left, Nits, Pre-existing.
3. **CHECK THESE CHOICES:** each `RISKY` pick (`<question> → <pick> (why safe; change in <spec> #<n>)`), then bars lowered: `Floor-exception`s, UNVERIFIED items, mutants left, new packages (`node .claude/kit/kit.mjs deps --list`), new learned checks.
4. **Needs Kim:** blocked tickets, failed packages, tasks only Kim can do, open findings, every `problems.md` line, then the top High Debt item as next ticket.
5. **Undo:** `git reset --hard <undo tag, or the start commit>` (Kim runs it).
6. **TEST IT YOURSELF:** only what a machine cannot judge (looks, reads, feels fast), as checkboxes; one line on what machines verified.
7. **Push line:** "Then say `push it, I authorize` and allow the push prompt." Cloud: "`ship it, I authorize`" (+ "not backed up yet" if never pushed). Never push.
