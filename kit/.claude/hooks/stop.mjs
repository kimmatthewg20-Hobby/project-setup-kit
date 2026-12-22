#!/usr/bin/env node
// Stop and StopFailure hook: the finish line of a /deliver run. Reads state only; never runs checks.
// Stop: while this session owns a run (run.json session = this session) whose next step is a ticket, ask Claude to go on.
//   It gives up (and writes problems.md) after run.stopBlocks continuations in a row with no ticket progress, so it can
//   never loop; Claude Code's own cap (8 blocks with no tool call) is the second wall. Otherwise: exit 0, silent.
// StopFailure (an API error ended the turn, e.g. a usage limit): one line in the run's problems.md, or
//   .claude/state/problems.md when this session owns no run. Claude Code ignores this event's output.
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
    if (!own) return;
    const cfg = config(root).value;
    let usage = {};
    try { usage = JSON.parse(readFileSync(join(root, run.USAGE), 'utf8')); } catch {}
    const next = run.nextOf(own.run, { usage, budget: cfg.budget });
    if (next.kind !== 'TICKET') return;
    // Count continuations in a row (stop_hook_active) that changed nothing; a ticket that moved on resets it.
    const file = join(root, '.claude/state/stop-hook.json'), stamp = `${own.folder}|${run.progress(own.run)}`;
    let s = {};
    try { s = JSON.parse(readFileSync(file, 'utf8')); } catch {}
    const count = s.stamp === stamp && input.stop_hook_active ? (s.count || 0) + 1 : 1; // a fresh stop starts a new chain
    mkdirSync(join(root, '.claude/state'), { recursive: true });
    writeFileSync(file, JSON.stringify({ stamp, count }));
    const t = next.tickets[0];
    if (count > cfg.run.stopBlocks) {
      if (count === cfg.run.stopBlocks + 1) run.problem(root, own.folder, `stop hook gave up: ${cfg.run.stopBlocks} continuations with no progress on ticket ${t.id} (${t.title})`);
      return;
    }
    console.log(JSON.stringify({ decision: 'block', reason: `Ticket ${t.id} (${t.title}) is next. Continue /deliver ${own.folder}: node .claude/kit/kit.mjs run next.` }));
  } catch { /* a broken state file never traps the session */ }
});
