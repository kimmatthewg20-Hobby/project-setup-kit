import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeRepo, KIT_REPO } from './helpers.mjs';

const { stats, ruleIds } = await import(join(KIT_REPO, 'kit/.claude/kit/cmd/guard-stats.mjs'));
const src = f => readFileSync(join(KIT_REPO, 'kit/.claude', f), 'utf8');
const LOG = [
  '2026-12-30T01:00:00.000Z env-read Bash cat .env',
  '2026-12-31T01:00:00.000Z env-read Bash cat .env',
  '2026-12-31T01:04:00.000Z env-read Bash cat .env',
  '2026-12-31T01:05:00.000Z allow:live-vercel Bash vercel --prod',
  '2026-12-31T01:06:00.000Z git-force-push Bash git push --force',
  '2026-12-31T02:06:00.000Z live-tool mcp__Supabase__execute_sql ',
  'not a log line',
].join('\n');

test('guard-stats: blocks per rule, repeats within 10 minutes, one-gate allows apart, quiet rules, a time window', () => {
  const s = stats(LOG, { ids: ['env-read', 'git-force-push', 'live-tool', 'rm-trash'] });
  assert.equal(s.total, 6);
  assert.deepEqual(s.blocks.map(b => [b.id, b.n]), [['env-read', 3], ['git-force-push', 1], ['live-tool', 1]]);
  assert.deepEqual(s.blocks[0].heads, ['cat .env (3)']);
  assert.deepEqual(s.blocks[2].heads, ['mcp__Supabase__execute_sql'], 'a connector tool shows its name');
  assert.equal(s.repeats, 1, 'the third cat .env came 4 minutes after the second; the first was a day before');
  assert.deepEqual(s.allows.map(a => [a.id, a.n]), [['live-vercel', 1]]);
  assert.deepEqual(s.quiet, ['rm-trash']);
  assert.equal(stats(LOG, { since: Date.parse('2026-12-31T01:30:00Z') }).total, 1);
});

test('guard-stats: knows every rule id the guard cases expect, and no git argument posing as one', () => {
  const ids = ruleIds([src('hooks/guard.mjs'), src('kit/cmd/deps.mjs')]);
  const cases = JSON.parse(readFileSync(join(KIT_REPO, 'test/guard-cases.json'), 'utf8')).groups;
  const expected = new Set(cases.flatMap(g => (g.block || []).filter(Array.isArray).map(c => c[1])));
  for (const id of expected) assert.ok(ids.includes(id), id);
  for (const id of ['git-force-push', 'nested', 'live-tool', 'cloud-main-push', 'github-api', 'deps-unchecked']) assert.ok(ids.includes(id), id);
  for (const id of ['symbolic-ref', 'rev-parse', 'sudo', 'grep-recursive', 'rm-root', 'brew-system', 'powershell']) assert.equal(ids.includes(id), false, id);
});

test('guard-stats: the command reads the repo\'s log and says so when there is none', () => {
  const repo = makeRepo();
  assert.match(repo.kit(['guard-stats']).stdout, /no blocks or one-gate allows logged yet/);
  repo.write('.claude/state/guard.log', `${LOG}\n`);
  const r = repo.kit(['guard-stats']);
  assert.equal(r.rc, 0, r.out);
  assert.match(r.stdout, /Blocks \(5; 1 repeated within 10 minutes\)/);
  assert.match(r.stdout, /live-vercel\s+vercel --prod/);
  assert.match(r.stdout, /Never fired here \(\d+\): .*rm-trash/);
  repo.cleanup();
});
