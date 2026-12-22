import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { makeRepo, cleanEnv, tempDir } from './helpers.mjs';

const setup = () => makeRepo({ files: { 'a.txt': 'a\n' }, commit: true });

test('swarm drop: a locked worktree (as Claude Code leaves them) is unlocked and removed (A-6)', () => {
  const repo = setup();
  const wt = join(repo.dir, '.claude/worktrees/agent-a1');
  assert.equal(repo.git('worktree', 'add', '-q', '-b', 'worktree-agent-a1', wt).status, 0);
  repo.git('worktree', 'lock', wt);
  const r = repo.kit(['swarm', 'drop', wt]);
  assert.equal(r.rc, 0, r.out);
  assert.match(r.stdout, /dropped/);
  assert.doesNotMatch(repo.git('worktree', 'list').stdout, /agent-a1/);
  assert.notEqual(repo.git('rev-parse', '--verify', 'worktree-agent-a1').status, 0, 'its branch is gone too');
  repo.cleanup();
});

test('swarm drop: a remove git refuses is reported as FAILED with exit 1, never as dropped', () => {
  const repo = setup();
  const wt = join(repo.dir, '.claude/worktrees/agent-b2');
  repo.git('worktree', 'add', '-q', '-b', 'worktree-agent-b2', wt);
  const bin = tempDir('fake-git-');
  const real = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim();
  writeFileSync(join(bin, 'git'), `#!/bin/sh\nif [ "$1" = worktree ] && [ "$2" = remove ]; then echo "fatal: cannot remove (test)" >&2; exit 128; fi\nexec "${real}" "$@"\n`);
  chmodSync(join(bin, 'git'), 0o755);
  const r = repo.kit(['swarm', 'drop', wt], { env: cleanEnv({ PATH: `${bin}:${process.env.PATH}` }) });
  assert.equal(r.rc, 1, r.out);
  assert.match(r.stdout, /FAILED to remove .*cannot remove \(test\)/);
  assert.doesNotMatch(r.stdout, /dropped/);
  assert.match(repo.git('worktree', 'list').stdout, /agent-b2/);
  repo.cleanup();
});

test('swarm collect: brings the worker\'s change home, keeps the check file, removes the worktree', () => {
  const repo = setup();
  repo.write('check.test.js', 'mine\n');
  const wt = join(repo.dir, '.claude/worktrees/agent-c3');
  repo.git('worktree', 'add', '-q', '-b', 'worktree-agent-c3', wt);
  writeFileSync(join(wt, 'b.txt'), 'b\n');
  writeFileSync(join(wt, 'check.test.js'), 'theirs\n');
  const r = repo.kit(['swarm', 'collect', wt, '--check', 'check.test.js']);
  assert.equal(r.rc, 0, r.out);
  assert.match(r.stdout, /brought home 1 file\(s\) from agent-c3: b\.txt/);
  assert.match(r.stdout, /NOTE the worker changed its copy of check\.test\.js/);
  assert.equal(repo.read('b.txt'), 'b\n');
  assert.equal(repo.read('check.test.js'), 'mine\n');
  assert.doesNotMatch(repo.git('worktree', 'list').stdout, /agent-c3/);
  repo.cleanup();
});

test('swarm prep: refuses a worktree that lacks the main folder\'s HEAD (worktree.baseRef, Ef-3)', () => {
  const repo = setup();
  const wt = join(repo.dir, '.claude/worktrees/agent-d4');
  repo.git('worktree', 'add', '-q', '-b', 'worktree-agent-d4', wt);
  repo.write('a.txt', 'newer\n');
  repo.commit('01: newer ticket');
  const r = spawnSync(process.execPath, [join(repo.dir, '.claude/kit/kit.mjs'), 'swarm', 'prep'], { cwd: wt, encoding: 'utf8', env: cleanEnv() });
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /does not contain the main folder's HEAD/);
  repo.git('-C', wt, 'merge', '-q', '--ff-only', 'main');
  const ok = spawnSync(process.execPath, [join(repo.dir, '.claude/kit/kit.mjs'), 'swarm', 'prep'], { cwd: wt, encoding: 'utf8', env: cleanEnv() });
  assert.equal(ok.status, 0, ok.stdout);
  repo.cleanup();
});

test('swarm checkpoint: saves changes off-branch, leaves HEAD and files alone; checkpoint-drop removes it', () => {
  const repo = setup();
  const head = repo.git('rev-parse', 'HEAD').stdout;
  repo.write('a.txt', 'changed\n');
  const r = repo.kit(['swarm', 'checkpoint', '04']);
  assert.equal(r.rc, 0, r.out);
  assert.match(r.stdout, /checkpoint 04 saved/);
  assert.equal(repo.git('rev-parse', 'HEAD').stdout, head);
  assert.equal(repo.git('show', 'refs/kit/wip/04:a.txt').stdout, 'changed\n');
  assert.match(repo.kit(['swarm', 'checkpoints']).stdout, /^04 /m);
  repo.kit(['swarm', 'checkpoint-drop', '04']);
  assert.notEqual(repo.git('rev-parse', '--verify', 'refs/kit/wip/04').status, 0);
  assert.equal(repo.kit(['swarm', 'usage']).rc, 2, 'the usage guard is gone');
  repo.cleanup();
});
