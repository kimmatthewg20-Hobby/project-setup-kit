import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRepo } from './helpers.mjs';

test('kit.mjs: help and unknown commands', () => {
  const repo = makeRepo();
  const help = repo.kit(['help']);
  assert.equal(help.rc, 0);
  for (const c of ['check', 'floor', 'secrets', 'identity', 'deps', 'learned', 'mutate', 'run', 'swarm', 'report', 'trash', 'push-gate', 'install-tool', 'doctor', 'data', 'smoke'])
    assert.match(help.stdout, new RegExp(`^  ${c} `, 'm'));
  assert.equal(repo.kit([]).rc, 2);
  assert.equal(repo.kit(['nope']).rc, 2);
  assert.doesNotMatch(repo.kit(['smoke']).stdout, /not built yet/);
  repo.cleanup();
});

test('smoke: the hooks start through run.sh on this machine: the guard allows ls and blocks a force push; a broken guard fails it', () => {
  const repo = makeRepo();
  const r = repo.kit(['smoke']);
  assert.equal(r.rc, 0, r.out);
  for (const what of ['guard allows a harmless command', 'guard blocks a force push', 'Stop hook exits 0', 'status line prints']) assert.match(r.stdout, new RegExp(`^PASS ${what}$`, 'm'));
  repo.write('.claude/hooks/guard.mjs', 'process.exit(0);\n'); // a guard that lets everything through
  const bad = repo.kit(['smoke']);
  assert.equal(bad.rc, 1);
  assert.match(bad.stdout, /^FAIL guard blocks a force push$/m);
  repo.cleanup();
});

test('kit.mjs <command> --help prints the command\'s usage and runs nothing (identity --help used to crash)', () => {
  const repo = makeRepo();
  const id = repo.kit(['identity', '--help']);
  assert.equal(id.rc, 0, id.out);
  assert.match(id.stdout, /identity <msg-file>/);
  assert.equal(repo.exists('--help'), false);
  const help = repo.kit(['help']).stdout;
  for (const c of help.split('\n').slice(1).map(l => l.trim().split(/\s+/)[0]).filter(Boolean)) {
    const r = repo.kit([c, '--help']);
    assert.equal(r.rc, 0, `${c}: ${r.out}`);
    assert.match(r.stdout, new RegExp(`kit\\.mjs ${c}\\b`), `${c} --help names its own usage`);
  }
  assert.equal(repo.kit(['identity', '-x']).rc, 2, 'an unknown flag is a usage error, not a file name');
  repo.cleanup();
});
