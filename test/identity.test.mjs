import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { makeRepo, cleanEnv, KIM } from './helpers.mjs';

const AI = 'Co-Authored-By: Claude <noreply@anthropic.com>';

test('identity: AI attribution lines are stripped from the commit message', () => {
  const repo = makeRepo({ commit: true });
  const f = join(repo.dir, '.git', 'MSG');
  writeFileSync(f, `feat: x\n\nbody\n\n${AI}\n🤖 Generated with [Claude Code](https://claude.com/claude-code)\n`);
  const r = repo.kit(['identity', f]);
  assert.equal(r.rc, 0, r.out);
  assert.equal(readFileSync(f, 'utf8'), 'feat: x\n\nbody\n');
  repo.cleanup();
});

test('identity: a commit by someone other than Kim is refused', () => {
  const repo = makeRepo({ commit: true });
  const f = join(repo.dir, '.git', 'MSG');
  writeFileSync(f, 'feat: x\n');
  const r = repo.kit(['identity', f], { env: cleanEnv({ GIT_AUTHOR_EMAIL: 'claude@anthropic.com', GIT_AUTHOR_NAME: 'Claude' }) });
  assert.equal(r.rc, 1);
  assert.match(r.stderr, /author is claude@anthropic\.com, expected/);
  const c = repo.kit(['identity', f], { env: cleanEnv({ GIT_COMMITTER_EMAIL: 'x@y.z' }) });
  assert.equal(c.rc, 1);
  assert.match(c.stderr, /committer is x@y\.z/);
  repo.cleanup();
});

test('identity: --range checks authors and AI lines of every commit', () => {
  const repo = makeRepo({ commit: true });
  repo.write('a.txt', '1\n');
  repo.commit('one');
  assert.equal(repo.kit(['identity', '--range', 'HEAD~1..HEAD']).rc, 0);
  repo.write('a.txt', '2\n');
  repo.commit(`two\n\n${AI}`);
  repo.write('a.txt', '3\n');
  repo.git('add', '-A');
  repo.git('-c', 'core.hooksPath=/dev/null', '-c', 'user.email=other@x.y', 'commit', '-qm', 'three');
  const r = repo.kit(['identity', '--range', 'HEAD~2..HEAD']);
  assert.equal(r.rc, 1);
  assert.match(r.stderr, /has an AI attribution line/);
  assert.match(r.stderr, new RegExp(`author is other@x\\.y, expected ${KIM.email.replace(/[.+]/g, '\\$&')}`));
  repo.cleanup();
});

test('identity: no message file is a usage error (exit 2)', () => {
  const repo = makeRepo();
  assert.equal(repo.kit(['identity']).rc, 2);
  repo.cleanup();
});

test('identity: --range also checks the committer (S-12)', () => {
  const repo = makeRepo({ commit: true });
  repo.write('a.txt', '1\n');
  repo.git('add', '-A');
  spawnSync('git', ['-c', 'core.hooksPath=/dev/null', 'commit', '-qm', 'one'], { cwd: repo.dir, env: cleanEnv({ GIT_COMMITTER_EMAIL: 'bot@x.y', GIT_COMMITTER_NAME: 'Bot' }) });
  const r = repo.kit(['identity', '--range', 'HEAD~1..HEAD']);
  assert.equal(r.rc, 1);
  assert.match(r.stderr, /committer is bot@x\.y, expected/);
  assert.doesNotMatch(r.stderr, /author is/);
  repo.cleanup();
});
