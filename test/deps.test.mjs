// deps never reaches the network here: a fake curl that always fails stands first on PATH.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRepo, cleanEnv, offlinePath, underFakeClaude, asKim } from './helpers.mjs';
import { rmSync } from 'node:fs';

const off = offlinePath();
test.after(() => rmSync(off.bin, { recursive: true, force: true }));
const env = (extra = {}) => cleanEnv({ PATH: off.PATH, ...extra });
const withNewDep = () => {
  const repo = makeRepo({ files: { 'package.json': '{"name":"a","dependencies":{"zod":"^3"}}\n' }, commit: true });
  repo.write('package.json', '{"name":"a","dependencies":{"zod":"^3","left-pad-xyz":"^1"}}\n');
  repo.git('add', 'package.json');
  return repo;
};

test('deps: a registry that cannot be reached is UNCHECKED, which is not a pass', () => {
  const repo = makeRepo();
  const r = repo.kit(['deps', 'npm', 'left-pad', '--why', 'padding'], { env: env() });
  assert.equal(r.rc, 1);
  assert.match(r.stdout, /UNCHECKED +npm:left-pad/);
  repo.cleanup();
});

test('deps: a package Kim allowed in kit.json passes without a lookup', () => {
  const repo = makeRepo();
  repo.write('.claude/kit.json', '{"install": {"allowPackages": ["npm:left-pad"]}}\n');
  const r = repo.kit(['deps', 'npm', 'left-pad'], { env: env() });
  assert.equal(r.rc, 0, r.out);
  assert.match(r.stdout, /PASS +npm:left-pad +allowed by Kim/);
  assert.match(repo.kit(['deps', '--list']).stdout, /PASS npm:left-pad/);
  repo.cleanup();
});

test('deps: --staged with no new dependency passes', () => {
  const repo = makeRepo({ files: { 'package.json': '{"name":"a","dependencies":{"zod":"^3"}}\n' }, commit: true });
  repo.write('package.json', '{"name":"a","version":"1.0.1","dependencies":{"zod":"^3"}}\n');
  repo.git('add', 'package.json');
  assert.equal(repo.kit(['deps', '--staged'], { env: env({ CLAUDECODE: '1' }) }).rc, 0);
  repo.cleanup();
});

test('deps: --staged refuses an unchecked new dependency on Claude\'s commit', () => {
  const repo = withNewDep();
  const r = repo.kit(['deps', '--staged'], { env: env({ CLAUDECODE: '1' }) });
  assert.equal(r.rc, 1);
  assert.match(r.stdout, /UNCHECKED +npm:left-pad-xyz/);
  assert.match(r.stdout, /commit refused/);
  repo.cleanup();
});

test('deps: --staged still checks when Claude\'s variables are dropped but Claude is the parent (M-6)', { skip: process.platform === 'win32' }, () => {
  const repo = withNewDep();
  const res = underFakeClaude(repo.dir, ['deps', '--staged'], { env: { PATH: off.PATH } });
  assert.equal(res.rc, 1, res.out);
  assert.match(res.stdout, /UNCHECKED +npm:left-pad-xyz/);
  repo.cleanup();
});

test('deps: --staged leaves Kim\'s own commits alone', t => {
  const repo = withNewDep();
  const r = asKim(repo.dir, ['deps', '--staged'], { env: { PATH: off.PATH } });
  if (!r) { t.skip('cannot leave the Claude parent process here'); repo.cleanup(); return; }
  assert.equal(r.rc, 0, r.out);
  assert.equal(r.stdout, '');
  repo.cleanup();
});

test('deps: an unknown ecosystem is a usage error (exit 2)', () => {
  const repo = makeRepo();
  assert.equal(repo.kit(['deps', 'maven', 'x'], { env: env() }).rc, 2);
  assert.equal(repo.kit(['deps', 'npm'], { env: env() }).rc, 2);
  repo.cleanup();
});
