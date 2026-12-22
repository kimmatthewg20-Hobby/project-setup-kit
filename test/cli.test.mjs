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
