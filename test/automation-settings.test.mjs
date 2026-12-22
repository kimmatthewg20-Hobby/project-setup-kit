import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { KIT_REPO, makeRepo, cleanEnv, run } from './helpers.mjs';

const json = f => JSON.parse(readFileSync(join(KIT_REPO, f), 'utf8'));

test('settings: auto mode (no defaultMode), worktrees from HEAD, long Bash timeouts, Stop and StopFailure hooks', () => {
  const s = json('merge/settings.json');
  assert.equal('defaultMode' in s.permissions, false, 'a defaultMode switches off auto mode (A-1)');
  assert.deepEqual(s.worktree, { baseRef: 'head' });
  assert.equal(s.env.BASH_DEFAULT_TIMEOUT_MS, '600000');
  assert.equal(s.env.BASH_MAX_TIMEOUT_MS, '1800000');
  // Claude waits for workers in the one /deliver turn: fork mode off, nothing moved to the background (V-A-1, A-8).
  assert.equal(s.env.CLAUDE_CODE_FORK_SUBAGENT, '0');
  assert.equal(s.env.CLAUDE_CODE_DISABLE_BACKGROUND_TASKS, '1');
  for (const ev of ['Stop', 'StopFailure']) assert.match(s.hooks[ev][0].hooks[0].command, /run\.sh\\?" stop\.mjs$/);
  const domains = json('merge/settings.local.json').sandbox.network.allowedDomains;
  for (const d of ['*.supabase.co', '*.supabase.com', '*.neon.tech', 'fonts.googleapis.com', 'fonts.gstatic.com']) assert.ok(domains.includes(d), d);
});

test('agents: every worker and reviewer has a turn cap; Explore and doubter skip CLAUDE.md', () => {
  const fm = name => readFileSync(join(KIT_REPO, `kit/.claude/agents/${name}.md`), 'utf8').split('\n---\n')[0];
  for (const a of ['worker', 'worker-deep', 'doubter', 'Explore']) assert.match(fm(a), /^maxTurns: \d+$/m, a);
  for (const a of ['doubter', 'Explore']) assert.match(fm(a), /^omitClaudeMd: true$/m, a);
});

test('session hook: no surface detection any more; this session\'s own run is not a second session', () => {
  const repo = makeRepo({ files: { '.scratch/f/run.json': JSON.stringify({ session: 's1', tickets: [] }), '.claude/state/active-run.json': JSON.stringify({ folder: '.scratch/f' }) } });
  repo.write('.claude/state/sessions/other.json', JSON.stringify({ session: 'other', seenAt: Date.now() }));
  const hook = sid => run(process.execPath, [repo.path('.claude/hooks/session.mjs')], { cwd: repo.dir, input: JSON.stringify({ session_id: sid }), env: cleanEnv({ CLAUDE_PROJECT_DIR: repo.dir }) });
  const mine = hook('s1');
  assert.equal(mine.rc, 0, mine.out);
  assert.doesNotMatch(mine.stdout, /Surface:|Session lock/);
  assert.equal(repo.exists('.claude/state/surface.json'), false);
  repo.write('.claude/state/sessions/other.json', JSON.stringify({ session: 'other', seenAt: Date.now() }));
  assert.match(hook('s9').stdout, /Session lock: 2 other Claude session/);
  repo.cleanup();
});
