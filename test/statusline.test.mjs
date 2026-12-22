import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { makeRepo, cleanEnv, run, tempDir, KIT_REPO } from './helpers.mjs';

const input = (over = {}) => ({ session_id: 's1', model: { display_name: 'Sonnet' },
  rate_limits: { five_hour: { used_percentage: 41.6, resets_at: 1 }, seven_day: { used_percentage: 20, resets_at: 2000000000 } },
  cost: { total_cost_usd: 0.25, total_duration_ms: 60000 }, ...over });

test('statusline: model, mode, 5h and 7d; saves the 7-day numbers and session cost, never re-stamping an old reading (A-4)', async () => {
  const repo = makeRepo();
  const unlockDir = tempDir('unlock-');
  const env = cleanEnv({ CLAUDE_PROJECT_DIR: repo.dir, KIT_UNLOCK_DIR: unlockDir });
  const line = i => run(process.execPath, [repo.path('.claude/hooks/statusline.mjs')], { cwd: repo.dir, input: JSON.stringify(i), env });
  const first = line(input());
  assert.equal(first.rc, 0);
  assert.equal(first.stdout.trim(), 'Sonnet · normal · 5h 42% · 7d 20%');
  const u1 = JSON.parse(repo.read('.claude/state/usage.json'));
  assert.deepEqual({ ...u1, receivedAt: 0 }, { sevenDay: 20, sevenDayResets: 2000000000, receivedAt: 0, session: 's1', costUsd: 0.25, durationMs: 60000 });
  assert.equal('fiveHour' in u1, false, 'the 5-hour numbers are not saved');
  await new Promise(r => setTimeout(r, 30));
  line(input()); // refreshInterval: the same numbers again
  assert.equal(JSON.parse(repo.read('.claude/state/usage.json')).receivedAt, u1.receivedAt, 'same numbers: receivedAt unchanged');
  await new Promise(r => setTimeout(r, 30));
  line(input({ rate_limits: { seven_day: { used_percentage: 21, resets_at: 2000000000 } } }));
  assert.ok(JSON.parse(repo.read('.claude/state/usage.json')).receivedAt > u1.receivedAt, 'new numbers: new receivedAt');
  // "unlocked" while Kim's signed push unlock for this session is live.
  const unlock = await import(join(KIT_REPO, 'kit/.claude/hooks/unlock.mjs'));
  process.env.KIT_UNLOCK_DIR = unlockDir;
  unlock.write(repo.dir, { session: 's1', authorizeAt: Date.now() }, { allowEnv: true });
  delete process.env.KIT_UNLOCK_DIR;
  assert.match(line(input()).stdout, / · unlocked\n$/);
  assert.doesNotMatch(line(input({ session_id: 's2' })).stdout, /unlocked/);
  repo.cleanup();
});
