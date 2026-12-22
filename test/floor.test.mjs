import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeRepo, tempDir, run, KIT_REPO } from './helpers.mjs';

const msg = (repo, text) => { const f = join(repo.dir, '.git', 'MSG'); writeFileSync(f, text); return f; };

test('floor: the kit\'s own setup commit passes (E-4)', () => {
  const repo = makeRepo({ files: { 'package.json': '{"type":"module","scripts":{"test":"node --test"}}\n' } });
  repo.git('add', '-A');
  const r = repo.kit(['floor', msg(repo, 'chore: project-setup kit')]);
  assert.equal(r.rc, 0, r.out);
  repo.cleanup();
});

test('floor: a silenced checker is refused, a Floor-exception line lets it through', () => {
  const repo = makeRepo({ files: { 'src/a.ts': 'export const a = 1;\n' }, commit: true });
  repo.write('src/a.ts', '// @ts-ignore\nexport const a: number = "x";\n');
  repo.git('add', '-A');
  const r = repo.kit(['floor', msg(repo, 'feat: a')]);
  assert.equal(r.rc, 1);
  assert.match(r.stderr, /\[silenced-checker\] src\/a\.ts/);
  const ok = repo.kit(['floor', msg(repo, 'feat: a\n\nFloor-exception: silenced-checker src/a.ts - library types are wrong upstream\n')]);
  assert.equal(ok.rc, 0, ok.out);
  assert.match(ok.stderr, /EXCEPTION \[silenced-checker\]/);
  repo.cleanup();
});

test('floor: a skipped test, a deleted test and a lost assertion are refused', () => {
  const repo = makeRepo({ files: {
    'src/a.test.js': "import test from 'node:test';\nimport assert from 'node:assert';\ntest('a', () => { assert.equal(1, 1); assert.ok(true); });\n",
    'src/b.test.js': "test('b', () => {});\n",
  }, commit: true });
  repo.write('src/a.test.js', "import test from 'node:test';\nimport assert from 'node:assert';\ntest.skip('a', () => { assert.equal(1, 1); });\n");
  repo.git('rm', '-q', 'src/b.test.js');
  repo.git('add', '-A');
  const r = repo.kit(['floor', msg(repo, 'test: tidy')]);
  assert.equal(r.rc, 1);
  for (const rule of ['test-made-easier', 'test-deleted', 'assertion-removed']) assert.match(r.stderr, new RegExp(`\\[${rule}\\]`));
  repo.cleanup();
});

test('floor: a loosened config and an empty catch are refused', () => {
  const repo = makeRepo({ files: { 'tsconfig.json': '{\n  "compilerOptions": {\n    "strict": true\n  }\n}\n', 'src/x.js': 'export {};\n' }, commit: true });
  repo.write('tsconfig.json', '{\n  "compilerOptions": {\n    "strict": false\n  }\n}\n');
  repo.write('src/x.js', 'try { run(); } catch (e) {}\n');
  repo.git('add', '-A');
  const r = repo.kit(['floor', msg(repo, 'chore')]);
  assert.equal(r.rc, 1);
  assert.match(r.stderr, /\[config-loosened\] tsconfig\.json/);
  assert.match(r.stderr, /\[unfinished-work\] src\/x\.js/);
  repo.cleanup();
});

test('floor: --worktree reports uncommitted changes, including new files', () => {
  const repo = makeRepo({ commit: true });
  repo.write('src/new.py', 'x = 1  # noqa\n');
  const r = repo.kit(['floor', '--worktree']);
  assert.equal(r.rc, 1);
  assert.match(r.stderr, /\[silenced-checker\] src\/new\.py/);
  repo.write('src/new.py', 'x = 1\n');
  assert.match(repo.kit(['floor', '--worktree']).stdout, /floor-guard: clean/);
  repo.cleanup();
});

test('floor: outside a git repo it cannot run (exit 2), never "clean"', () => {
  const dir = tempDir();
  const r = run(process.execPath, [join(KIT_REPO, 'kit/.claude/kit/kit.mjs'), 'floor', '--worktree'], { cwd: dir });
  assert.equal(r.rc, 2, r.out);
  assert.match(r.stderr, /not inside a git work tree/);
});
