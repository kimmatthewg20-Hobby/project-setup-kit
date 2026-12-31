#!/usr/bin/env node
// Status line: model · kit mode · 5h and 7d use · "unlocked" while a push or setup unlock is live · kit failure reports (bug).
// Saves .claude/state/usage.json for `kit.mjs run`: the 7-day numbers (WAIT-WEEKLY) and this session's cost and time.
// refreshInterval re-runs it with the numbers it last received, so receivedAt changes only when the numbers do.
import fs from 'node:fs';
import path from 'node:path';
import * as unlock from './unlock.mjs';
import { config } from '../kit/lib.mjs';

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
  try { kit = config(root).value; } catch {} // defaults.json under the repo's kit.json
  const u = input.session_id ? unlock.read(root, String(input.session_id), { allowEnv: true }) : {};
  const live = (t, min) => typeof t === 'number' && Date.now() - t < min * 60000;
  const parts = [(input.model && (input.model.display_name || input.model.id)) || 'Claude', kit.swarm === true ? `swarm ${kit.maxAgents}` : 'normal'];
  if (five !== null) parts.push(`5h ${five}%`);
  if (week !== null) parts.push(`7d ${week}%`);
  if (live(u.authorizeAt, unlock.LIFE.authorizeMin) || live(u.setupAt, unlock.LIFE.setupMin)) parts.push('unlocked');
  let reports = 0;
  try { reports = fs.readdirSync(path.join(root, '.claude/state/kit-reports')).filter(f => f.endsWith('.md')).length; } catch {}
  if (reports) parts.push(`kit reports ${reports}`);
  console.log(parts.join(' · '));
});
