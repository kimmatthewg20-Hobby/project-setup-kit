#!/usr/bin/env node
// Stop and StopFailure hook, the finish line of a /deliver run (reads state only, never runs checks).
// Stop: while this session owns a run whose next step is a ticket or a finish step (or, once it is over, an automated
// /feature has a slice open), ask Claude to go on; after run.stopBlocks continuations with
// no ticket progress it gives up and writes problems.md (Claude Code's own 8-block cap is the second wall).
// Silent while a subagent or shell command still runs in the background: its report starts the next turn anyway.
// StopFailure (an API error, e.g. a usage limit): one line in the run's problems.md, else .claude/state/problems.md.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

let raw = '';
process.stdin.on('data', d => (raw += d)).on('end', async () => {
  let input = {};
  try { input = JSON.parse(raw); } catch {}
  const root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
  try {
    const run = await import('../kit/cmd/run.mjs'), { config } = await import('../kit/lib.mjs');
    const own = run.activeRun(root, input.session_id);
    if (input.hook_event_name === 'StopFailure') {
      const cur = own && own.run.current ? ` during ticket ${own.run.current.id}` : '';
      run.problem(root, own && own.folder, `turn stopped by an API error (${input.error || 'unknown'})${cur}: ${String(input.last_assistant_message || '').slice(0, 200)}`);
      return;
    }
    if (!own || run.paused(root, input.session_id)) return; // paused: Kim spoke (prompt hook)
    const busy = t => /^(subagent|shell|workflow|teammate)$/.test(t.type) && !/^(completed|done|failed|killed|stopped|cancell?ed)$/i.test(t.status || '');
    if ((input.background_tasks || []).some(busy)) return;
    const cfg = config(root).value;
    let usage = {};
    try { usage = JSON.parse(readFileSync(join(root, run.USAGE), 'utf8')); } catch {}
    const next = run.nextOf(own.run, { usage, budget: cfg.budget });
    const slice = next.kind === 'DONE' || next.kind === 'BLOCKED' ? run.openSlice(root, own.folder) : null;
    const what = next.kind === 'TICKET' ? `Ticket ${next.tickets[0].id} (${next.tickets[0].title})` : next.kind === 'FINISH' ? `Finish step ${next.step}` : null;
    // A weekly wait needs its one-shot resume job; session_crons (when Claude Code sends it) shows whether it was made.
    const noJob = next.kind === 'WAIT-WEEKLY' && Array.isArray(input.session_crons) && !input.session_crons.some(c => /^\s*\/(?:[\w-]+:)?(deliver|feature\s+continue)\b/.test(c.prompt || ''));
    if (!what && !slice && !noJob) return;
    // Count continuations in a row (stop_hook_active) that changed nothing; a ticket or finish step that moved on resets it.
    const file = join(root, '.claude/state/stop-hook.json'), stamp = `${own.folder}|${run.progress(own.run)}|${slice ? `${slice.id} ${slice.status}` : ''}`;
    let s = {};
    try { s = JSON.parse(readFileSync(file, 'utf8')); } catch {}
    const count = s.stamp === stamp && input.stop_hook_active ? (s.count || 0) + 1 : 1; // a fresh stop starts a new chain
    mkdirSync(join(root, '.claude/state'), { recursive: true });
    writeFileSync(file, JSON.stringify({ stamp, count }));
    const label = what || (noJob ? 'the weekly resume job' : `Slice ${slice.id} (${slice.status}) in ${slice.file}`);
    if (count > cfg.run.stopBlocks) {
      if (count === cfg.run.stopBlocks + 1) run.problem(root, own.folder, `stop hook gave up: ${cfg.run.stopBlocks} continuations with no progress on ${label}`);
      return;
    }
    const reason = what ? `${what} is next${next.kind === 'FINISH' ? ' (.claude/skills/deliver/finish.md)' : ''}. Continue /deliver ${own.folder}: node .claude/kit/kit.mjs run next.`
      : noJob ? `The weekly wait has no resume job: make one one-shot CronCreate at "${next.cron}" with the prompt "/deliver ${own.folder}" (quiet under /feature: say deliver: wait-weekly ${next.cron}), then end the turn.`
      : `${label} is open. Continue /feature continue ${slice.feature}.`;
    console.log(JSON.stringify({ decision: 'block', reason }));
  } catch { /* a broken state file never traps the session */ }
});
