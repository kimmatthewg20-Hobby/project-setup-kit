// Do the kit's hooks run on this machine? Starts each through run.sh, as Claude Code does (four quick spawns):
//   node .claude/kit/kit.mjs smoke     the guard allows a harmless command and blocks a force push; Stop and status line exit 0
// Exit 1 when a hook does not behave (doctor runs it too); a failure also writes a kit failure report (bug).
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { autoReport } from './bug.mjs';

export async function main() {
  const root = resolve('.'), env = { ...process.env, CLAUDE_PROJECT_DIR: root };
  const hook = (name, input) => spawnSync('sh', ['.claude/hooks/run.sh', name],
    { input: JSON.stringify({ session_id: 'kit-smoke', cwd: root, ...input }), encoding: 'utf8', env, timeout: 30000 });
  const bash = command => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } });
  const seen = [];
  const at = (name, input) => { const r = hook(name, input); seen.push(`${name}: exit ${r.status ?? r.signal ?? r.error}\n${String(r.stderr || '').trim()}`); return r; };
  const checks = [
    ['guard allows a harmless command', () => at('guard.mjs', bash('ls')).status === 0],
    ['guard blocks a force push', () => at('guard.mjs', bash('git push --force origin main')).status === 2],
    ['Stop hook exits 0', () => at('stop.mjs', { hook_event_name: 'Stop' }).status === 0],
    ['status line prints', () => { const r = at('statusline.mjs', {}); return r.status === 0 && r.stdout.trim() !== ''; }],
  ];
  const failed = [];
  for (const [what, ok] of checks) { const pass = ok(); if (!pass) failed.push(`${what}\n${seen.at(-1)}`); console.log(`${pass ? 'PASS' : 'FAIL'} ${what}`); }
  const bad = failed.length;
  if (bad) autoReport(root, { area: 'hooks', title: `smoke: ${bad} hook check(s) failed`, command: 'node .claude/kit/kit.mjs smoke',
    expected: 'every kit hook runs through .claude/hooks/run.sh on this machine (GUIDE section 6)', actual: failed.map(f => f.split('\n')[0]).join('; '), error: failed.join('\n\n') });
  console.log(`smoke: ${bad ? `${bad} hook check(s) failed (GUIDE section 6; node .claude/kit/kit.mjs doctor)` : 'the kit hooks run on this machine'}`);
  return bad ? 1 : 0;
}
