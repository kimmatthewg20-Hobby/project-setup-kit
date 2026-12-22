import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRepo } from './helpers.mjs';

const files = {
  'package.json': JSON.stringify({ type: 'module', scripts: { test: 'node test/math.js' } }), // not node --test: it would report to this runner
  'src/math.js': 'export const max = (a, b) => (a > b ? a : b); // a > b in a comment is not mutated\nexport const isZero = n => n === 0;\n',
  'test/math.js': "import assert from 'node:assert/strict';\nimport { max, isZero } from '../src/math.js';\n"
    + 'assert.equal(max(3, 1), 3);\nassert.equal(max(1, 3), 3);\nassert.equal(isZero(0), true);\n',
};

test('mutate (built-in engine): lists, runs, reports the survivor and restores the file', () => {
  const repo = makeRepo({ files, commit: true });
  const list = repo.kit(['mutate', 'src/math.js', '--list']);
  assert.equal(list.rc, 0, list.out);
  assert.match(list.stdout, /builtin +src\/math\.js \(lines all\)/);
  assert.match(list.stdout, /builtin: 2 mutant\(s\)/);
  assert.match(list.stdout, /src\/math\.js:1:\d+ > -> >=/);
  assert.match(list.stdout, /src\/math\.js:2:\d+ === -> !==/);
  const r = repo.kit(['mutate', 'src/math.js']);
  assert.equal(r.rc, 0, r.out);
  assert.match(r.stdout, /^SURVIVED src\/math\.js:1:\d+ `>` -> `>=`$/m);
  assert.doesNotMatch(r.stdout, /SURVIVED src\/math\.js:2/);
  assert.match(r.stdout, /mutate: score 50% · 1 caught · 1 survived/);
  assert.equal(repo.read('src/math.js'), files['src/math.js']);
  const report = JSON.parse(repo.read('.trash/mutation/report.json'));
  assert.deepEqual(report.mutants.map(m => m.status).sort(), ['killed', 'survived']);
  assert.equal(report.files['src/math.js'].score, 50);
  repo.cleanup();
});

test('mutate: changed lines only, bad arguments, red tests before mutating, an interrupted run restored', () => {
  const repo = makeRepo({ files, commit: true });
  assert.match(repo.kit(['mutate']).stdout, /nothing to mutate/);
  repo.write('src/math.js', `${files['src/math.js']}export const neg = n => n < 0;\n`);
  const changed = repo.kit(['mutate', '--list']);
  assert.match(changed.stdout, /lines changed since HEAD \(uncommitted\)/);
  assert.match(changed.stdout, /src\/math\.js \(lines 3\)/);
  assert.match(changed.stdout, /builtin: 1 mutant\(s\)/);
  assert.equal(repo.kit(['mutate', '--max', '0']).rc, 2);
  assert.equal(repo.kit(['mutate', '--engine', 'nope']).rc, 2);
  assert.equal(repo.kit(['mutate', '--base', 'no-such-ref']).rc, 2);
  assert.equal(repo.kit(['mutate', 'missing.js']).rc, 2);
  repo.write('.trash/mutation/active.json', JSON.stringify({ file: 'src/math.js', content: 'export const restored = n => n > 1;\n' }));
  repo.write('test/math.js', "throw new Error('red');\n");
  const red = repo.kit(['mutate', 'src/math.js']);
  assert.match(red.stdout, /restored src\/math\.js from an interrupted run/);
  assert.equal(red.rc, 1, red.out);
  assert.match(red.stdout, /FAIL builtin: the tests fail before any mutation/);
  assert.equal(repo.read('src/math.js'), 'export const restored = n => n > 1;\n');
  repo.cleanup();
});
