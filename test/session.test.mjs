import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRepo, run, cleanEnv } from './helpers.mjs';

const hook = (repo, name, input, args = []) => run(process.execPath, [repo.path(`.claude/hooks/${name}`), ...args], {
  cwd: repo.dir, input: JSON.stringify(input), env: cleanEnv({ CLAUDE_PROJECT_DIR: repo.dir, KIT_UNLOCK_DIR: repo.path('.unlock') }) });

test('session start: sets Kim as the git author and prints no Shell line (rules/kit.md holds it)', () => {
  const repo = makeRepo();
  repo.git('config', 'user.email', 'someone@else');
  const r = hook(repo, 'session.mjs', { session_id: 'a1' });
  assert.equal(r.rc, 0, r.out);
  assert.match(r.stdout, /^Git author for this repo: Kim Test <1\+kim@users\.noreply\.github\.com>/m);
  assert.equal(repo.git('config', 'user.email').stdout.trim(), '1+kim@users.noreply.github.com');
  assert.doesNotMatch(r.stdout, /^Shell:/m);
  assert.ok(repo.exists('.claude/state/sessions/a1.json'));
  repo.write('.claude/identity.json', '{}');
  assert.match(hook(repo, 'session.mjs', { session_id: 'a1' }).stdout, /WARNING: \.claude\/identity\.json missing/);
  repo.cleanup();
});

test('prompt hook: a plain message prints nothing (no router line); autogrill promises neither swarm mode nor a usage guard', () => {
  const repo = makeRepo();
  const plain = hook(repo, 'prompt.mjs', { session_id: 'p1', prompt: 'what does the export do?' });
  assert.equal(plain.rc, 0, plain.out);
  assert.equal(plain.stdout, '');
  const ag = hook(repo, 'prompt.mjs', { session_id: 'p1', prompt: 'autogrill: CSV export' }).stdout;
  assert.match(ag, /^Autogrill \(hook-confirmed/m);
  assert.doesNotMatch(ag, /swarm|usage guard|Router|CLAUDE\.md|tier/i);
  repo.cleanup();
});

test('session start after a compaction: one line on where this session\'s run stands', () => {
  const repo = makeRepo({ files: { '.scratch/f/run.json': JSON.stringify({ folder: '.scratch/f', session: 'c1', tickets: [{ id: '01', title: 'First', deps: [], status: 'red' }] }),
    '.claude/state/active-run.json': JSON.stringify({ folder: '.scratch/f' }) } });
  assert.match(hook(repo, 'session.mjs', { session_id: 'c1', source: 'compact' }).stdout, /^Run in progress: \.scratch\/f, next: 01 First\. Carry on/m);
  assert.doesNotMatch(hook(repo, 'session.mjs', { session_id: 'c1', source: 'startup' }).stdout, /Run in progress/);
  assert.doesNotMatch(hook(repo, 'session.mjs', { session_id: 'c2', source: 'compact' }).stdout, /Run in progress/);
  repo.cleanup();
});
