import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeRepo, KIT_REPO } from './helpers.mjs';

const pkg = test => JSON.stringify({ type: 'module', scripts: { test } });

test('check --list: the steps this repo has and where each comes from', () => {
  const repo = makeRepo({ files: { 'package.json': pkg('node --test') } });
  const r = repo.kit(['check', '--list']);
  assert.equal(r.rc, 0);
  assert.match(r.stdout, /^stacks: node$/m);
  assert.match(r.stdout, /^test +npm run test +\(package\.json "test" script\)$/m);
  assert.match(r.stdout, /^learned +node \.claude\/kit\/kit\.mjs learned/m);
  assert.match(r.stdout, /^floor +node \.claude\/kit\/kit\.mjs floor --worktree/m);
  repo.cleanup();
});

test('check --list: a Rust repo gets the cargo steps (or a MISSING step when cargo is absent)', () => {
  const repo = makeRepo({ files: { 'Cargo.toml': '[package]\nname = "a"\nversion = "0.1.0"\n' } });
  const r = repo.kit(['check', '--list']);
  assert.equal(r.rc, 0);
  assert.match(r.stdout, /^stacks: rust$/m);
  assert.match(r.stdout, /^test +(cargo test --manifest-path Cargo\.toml --workspace|MISSING)/m);
  repo.cleanup();
});

test('check: red tests fail the run, green ones pass it', () => {
  const repo = makeRepo({ files: { 'package.json': pkg('node -e "process.exit(3)"') } });
  const red = repo.kit(['check', '--only', 'test']);
  assert.equal(red.rc, 1);
  assert.match(red.stdout, /FAIL test \(exit 3/);
  repo.write('package.json', pkg('node -e "process.exit(0)"'));
  const green = repo.kit(['check', '--only', 'test']);
  assert.equal(green.rc, 0, green.out);
  assert.match(green.stdout, /PASS test/);
  repo.cleanup();
});

test('check: nothing checked is not green', () => {
  const repo = makeRepo({ files: { 'README.md': '# a\n' } });
  const r = repo.kit(['check']);
  assert.equal(r.rc, 1);
  assert.match(r.stdout, /FAIL checks: no format, lint, typecheck or test step found/);
  repo.cleanup();
});

test('check: kit.json overrides steps; a typo in kit.json stops the run (exit 2) instead of adding a step', () => {
  const repo = makeRepo({ files: { 'package.json': pkg('node -e "process.exit(1)"') } });
  repo.write('.claude/kit.json', JSON.stringify({ checks: { test: 'node -e process.exit(0)' } }));
  assert.equal(repo.kit(['check', '--only', 'test']).rc, 0);
  repo.write('.claude/kit.json', JSON.stringify({ checks: { tset: 'echo hi', test: 'true' } }));
  const r = repo.kit(['check']);
  assert.equal(r.rc, 2);
  assert.match(r.stderr, /checks\.tset: unknown key/);
  repo.cleanup();
  // The guide says so (a wrong value stops check and every commit), not that it keeps the default.
  const guide = readFileSync(join(KIT_REPO, 'kit/.claude/kit/GUIDE.md'), 'utf8').split('## 5.')[1].split('## 6.')[0];
  assert.match(guide, /A wrong value stops `check`, and so every commit and push/);
  assert.doesNotMatch(guide, /keeps the default/);
});

test('check: a Supabase repo gets the data step, and a table without RLS fails the run; a plain repo has no data step', () => {
  const plain = makeRepo({ files: { 'package.json': pkg('node -e "process.exit(0)"') } });
  assert.doesNotMatch(plain.kit(['check', '--list']).stdout, /^data /m);
  plain.cleanup();
  const repo = makeRepo({ files: {
    'package.json': JSON.stringify({ type: 'module', scripts: { test: 'node -e "process.exit(0)"' }, dependencies: { '@supabase/supabase-js': '^2.0.0' } }),
    'supabase/migrations/0001_init.sql': 'create table public.payouts (id bigint primary key);\n',
  } });
  assert.match(repo.kit(['check', '--list']).stdout, /^data +node \.claude\/kit\/kit\.mjs data +\(kit \(supabase\)\)$/m);
  const red = repo.kit(['check', '--only', 'test,data']);
  assert.equal(red.rc, 1, red.out);
  assert.match(red.stdout, /PASS test/);
  assert.match(red.stdout, /FAIL data/);
  repo.write('supabase/migrations/0001_init.sql', 'create table public.payouts (id bigint primary key);\nalter table public.payouts enable row level security;\n');
  const green = repo.kit(['check', '--only', 'test,data']);
  assert.equal(green.rc, 0, green.out);
  assert.match(green.stdout, /PASS data/);
  repo.cleanup();
});

test('check --only format,lint --if-present (the fresh pre-commit hook): skips cleanly without those steps, still fails a red one', () => {
  const repo = makeRepo({ files: { 'package.json': pkg('node -e "process.exit(0)"') } });
  const none = repo.kit(['check', '--only', 'format,lint', '--if-present']);
  assert.equal(none.rc, 0, none.out);
  assert.match(none.stdout, /no format or lint step in this repo \(skipped\)/);
  assert.equal(repo.kit(['check', '--only', 'format,lint']).rc, 1, 'without --if-present a missing step still fails');
  repo.write('package.json', JSON.stringify({ type: 'module', scripts: { test: 'node -e 0', lint: 'node -e "process.exit(4)"' } }));
  const red = repo.kit(['check', '--only', 'format,lint', '--if-present']);
  assert.equal(red.rc, 1, red.out);
  assert.match(red.stdout, /FAIL lint \(exit 4/);
  repo.cleanup();
});

test('a fresh install with no format or lint step: the first commit goes through the kit hooks', () => {
  const repo = makeRepo({ install: false, files: { 'package.json': pkg('node -e 0'), 'index.js': 'export const a = 1;\n' } });
  assert.equal(repo.install().rc, 0);
  repo.write('.claude/identity.json', JSON.stringify({ name: 'Kim Test', email: '1+kim@users.noreply.github.com' }));
  repo.git('add', '-A');
  const c = repo.git('commit', '-qm', 'setup');
  assert.equal(c.status, 0, `${c.stdout}${c.stderr}`);
  repo.cleanup();
});
