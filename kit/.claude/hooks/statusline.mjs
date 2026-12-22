#!/usr/bin/env node
// Status line: model · kit mode · 5h and 7d use · "unlocked" while Kim's push or setup unlock is live.
// Saves .claude/state/usage.json for `kit.mjs run`: the 7-day numbers (for WAIT-WEEKLY) and this session's cost and time
// (per-ticket cost). Claude Code sends new numbers only with a new reply; refreshInterval re-runs this with the numbers it
// last received, so receivedAt changes only when the numbers do (an old reading is never stamped as new).
import fs from 'node:fs';
import path from 'node:path';
import * as unlock from './unlock.mjs';

let raw = '';
process.stdin.on('data', d => (raw += d)).on('end', () => {
  let input = {};
  try { input = JSON.parse(raw); } catch {}
  const root = process.env.CLAUDE_PROJECT_DIR || (input.workspace && input.workspace.project_dir) || input.cwd || process.cwd();
  const pct = w => (w && typeof w.used_percentage === 'number' && isFinite(w.used_percentage) ? Math.round(w.used_percentage) : null);
  const rl = input.rate_limits || {}, five = pct(rl.five_hour), week = pct(rl.seven_day), cost = input.cost || {};
  const file = path.join(root, '.claude/state/usage.json');
  let old = {};
  try { old = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  const next = { ...old };
  if (week !== null) {
    const resets = (rl.seven_day && rl.seven_day.resets_at) || null;
    if (week !== old.sevenDay || resets !== old.sevenDayResets) Object.assign(next, { sevenDay: week, sevenDayResets: resets, receivedAt: Date.now() });
  }
  if (input.session_id && typeof cost.total_cost_usd === 'number') Object.assign(next, { session: input.session_id, costUsd: cost.total_cost_usd, durationMs: cost.total_duration_ms ?? null });
  if (JSON.stringify(next) !== JSON.stringify(old)) try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(next)); } catch {}

  let kit = {};
  try { kit = JSON.parse(fs.readFileSync(path.join(root, '.claude/kit.json'), 'utf8')); } catch {}
  const u = input.session_id ? unlock.read(root, String(input.session_id), { allowEnv: true }) : {};
  const live = (t, min) => typeof t === 'number' && Date.now() - t < min * 60000;
  const parts = [(input.model && (input.model.display_name || input.model.id)) || 'Claude', kit.swarm === true ? `swarm ${kit.maxAgents || 5}` : 'normal'];
  if (five !== null) parts.push(`5h ${five}%`);
  if (week !== null) parts.push(`7d ${week}%`);
  if (live(u.authorizeAt, 30) || live(u.setupAt, 120)) parts.push('unlocked');
  console.log(parts.join(' · '));
});
