// Do the kit's hooks run on this machine? Starts each through run.sh, as Claude Code does (four quick spawns):
//   node .claude/kit/kit.mjs smoke     the guard allows a harmless command and blocks a force push; Stop and status line exit 0
// Exit 1 when a hook does not behave (doctor runs it too).
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

export async function main() {
  const root = resolve('.'), env = { ...process.env, CLAUDE_PROJECT_DIR: root };
  const hook = (name, input) => spawnSync('sh', ['.claude/hooks/run.sh', name],
    { input: JSON.stringify({ session_id: 'kit-smoke', cwd: root, ...input }), encoding: 'utf8', env, timeout: 30000 });
  const bash = command => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } });
  const checks = [
    ['guard allows a harmless command', () => hook('guard.mjs', bash('ls')).status === 0],
    ['guard blocks a force push', () => hook('guard.mjs', bash('git push --force origin main')).status === 2],
    ['Stop hook exits 0', () => hook('stop.mjs', { hook_event_name: 'Stop' }).status === 0],
    ['status line prints', () => { const r = hook('statusline.mjs', {}); return r.status === 0 && r.stdout.trim() !== ''; }],
  ];
  let bad = 0;
  for (const [what, ok] of checks) { const pass = ok(); bad += pass ? 0 : 1; console.log(`${pass ? 'PASS' : 'FAIL'} ${what}`); }
  console.log(`smoke: ${bad ? `${bad} hook check(s) failed (GUIDE section 6; node .claude/kit/kit.mjs doctor)` : 'the kit hooks run on this machine'}`);
  return bad ? 1 : 0;
}
