import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRepo } from './helpers.mjs';

test('kit.mjs: help, unknown commands and commands not built yet', () => {
  const repo = makeRepo();
  const help = repo.kit(['help']);
  assert.equal(help.rc, 0);
  for (const c of ['check', 'floor', 'secrets', 'identity', 'deps', 'learned', 'mutate', 'run', 'swarm', 'report', 'trash', 'push-gate', 'install-tool', 'doctor', 'data'])
    assert.match(help.stdout, new RegExp(`^  ${c} `, 'm'));
  assert.equal(repo.kit([]).rc, 2);
  assert.equal(repo.kit(['nope']).rc, 2);
  for (const c of ['smoke']) {
    const r = repo.kit([c]);
    assert.equal(r.rc, 2);
    assert.match(r.stdout, /not built yet/);
  }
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
