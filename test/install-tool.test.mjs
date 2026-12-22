// Only the offline paths: the list and refusals. Nothing is downloaded.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRepo } from './helpers.mjs';

test('install-tool: --list names the official installers', () => {
  const repo = makeRepo();
  const r = repo.kit(['install-tool', '--list']);
  assert.equal(r.rc, 0);
  for (const t of ['rustup', 'uv', 'bun', 'deno']) assert.match(r.stdout, new RegExp(`^${t} +https://`, 'm'));
  repo.cleanup();
});

test('install-tool: a tool not on the list, or no tool, is refused (exit 2)', () => {
  const repo = makeRepo();
  const r = repo.kit(['install-tool', 'evil']);
  assert.equal(r.rc, 2);
  assert.match(r.stdout, /"evil" is not on the list/);
  assert.equal(repo.kit(['install-tool']).rc, 2);
  repo.cleanup();
});
