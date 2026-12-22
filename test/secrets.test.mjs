import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRepo } from './helpers.mjs';

test('secrets: a staged key is refused, its value never printed', () => {
  const repo = makeRepo({ commit: true });
  const key = `AKIA${'Q'.repeat(16)}`;
  repo.write('src/cfg.ts', `export const k = "${key}";\n`);
  repo.git('add', '-A');
  const r = repo.kit(['secrets']);
  assert.equal(r.rc, 1);
  assert.match(r.stderr, /src\/cfg\.ts:1: AWS access key/);
  assert.doesNotMatch(r.out, new RegExp(key));
  repo.cleanup();
});

test('secrets: a staged .env file is refused; .env.example is fine', () => {
  const repo = makeRepo({ commit: true });
  repo.write('.env', 'X=1\n').write('.env.example', 'X=\n');
  repo.git('add', '-f', '.env', '.env.example');
  const r = repo.kit(['secrets']);
  assert.equal(r.rc, 1);
  assert.match(r.stderr, /\.env: secret file/);
  assert.doesNotMatch(r.stderr, /\.env\.example/);
  repo.cleanup();
});

test('secrets: clean staged files pass', () => {
  const repo = makeRepo({ commit: true });
  repo.write('src/a.ts', 'export const a = 1;\n');
  repo.git('add', '-A');
  assert.equal(repo.kit(['secrets']).rc, 0);
  repo.cleanup();
});
