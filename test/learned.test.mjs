import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRepo } from './helpers.mjs';

const rule = JSON.stringify({ id: 'no-console', why: 'logs leak data', files: ['src/**/*.ts'], pattern: 'console\\.log', message: 'use the logger' });

test('learned: a rule is added, then a new hit fails the run', () => {
  const repo = makeRepo({ files: { 'src/a.ts': 'export const a = 1;\n' } });
  const add = repo.kit(['learned', '--add', rule]);
  assert.equal(add.rc, 0, add.out);
  assert.match(repo.kit(['learned', '--list']).stdout, /learned\/no-console: use the logger/);
  assert.equal(repo.kit(['learned']).rc, 0);
  repo.write('src/b.ts', 'console.log(user.email);\n');
  const r = repo.kit(['learned']);
  assert.equal(r.rc, 1);
  assert.match(r.stdout, /learned\/no-console src\/b\.ts:1/);
  repo.cleanup();
});

test('learned: existing hits refuse the add unless grandfathered, and a cleaned file leaves the exceptions', () => {
  const repo = makeRepo({ files: { 'src/old.ts': 'console.log(1);\n' } });
  assert.equal(repo.kit(['learned', '--add', rule]).rc, 1);
  assert.equal(repo.kit(['learned', '--add', rule, '--grandfather']).rc, 0);
  assert.equal(repo.kit(['learned']).rc, 0);
  repo.write('src/old.ts', 'export {};\n');
  assert.match(repo.kit(['learned']).stdout, /exceptions that are clean now were removed/);
  assert.deepEqual(JSON.parse(repo.read('.claude/learned-checks.json')).rules[0].exceptions, []);
  repo.cleanup();
});

test('learned: bad input is a usage error (exit 2), and a rule id is never replaced', () => {
  const repo = makeRepo();
  assert.equal(repo.kit(['learned', '--add', '{not json']).rc, 2);
  assert.equal(repo.kit(['learned', '--add', JSON.stringify({ id: 'x' })]).rc, 2);
  assert.equal(repo.kit(['learned', '--add', rule]).rc, 0);
  assert.equal(repo.kit(['learned', '--add', rule]).rc, 2);
  repo.cleanup();
});
