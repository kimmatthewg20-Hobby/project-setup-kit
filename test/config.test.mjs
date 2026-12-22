import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { KIT_REPO, tempDir } from './helpers.mjs';

const lib = await import(join(KIT_REPO, 'kit/.claude/kit/lib.mjs'));
const read = f => JSON.parse(readFileSync(join(KIT_REPO, 'kit/.claude/kit', f), 'utf8'));
const schema = read('kit.schema.json'), defaults = read('defaults.json');
const repoWith = text => { const d = tempDir(); mkdirSync(join(d, '.claude')); if (text !== null) writeFileSync(join(d, '.claude/kit.json'), text); return d; };

test('config: defaults.json passes its own schema', () => assert.deepEqual(lib.validate(defaults, schema), []));

test('config: unknown keys, wrong types, ranges, enums and patterns are errors', () => {
  const errs = lib.validate({ swarm: 'yes', mutaton: {}, maxAgents: 9, feature: { afterGrill: 'later' }, checks: { tset: 'x', 'test:rust': false },
    install: { allowPackages: ['left-pad'] }, budget: { stopAt7d: 85.5 } }, schema);
  for (const want of [/^swarm: .*expected boolean/, /^mutaton: unknown key/, /^maxAgents: 9 is above 5/, /^feature\.afterGrill: .*not one of/,
    /^checks\.tset: unknown key/, /^install\.allowPackages\[0\]: .*does not match/, /^budget\.stopAt7d: .*expected integer/])
    assert.ok(errs.some(e => want.test(e)), `missing ${want}`);
  assert.ok(!errs.some(e => /test:rust/.test(e)), 'a stack-suffixed step is allowed');
});

test('config: kit.json wins over defaults; a key with an error keeps its default', () => {
  const { value, errors } = lib.config(repoWith(JSON.stringify({ maxAgents: 3, budget: { stopAt7d: 50 }, swarm: 'yes' })));
  assert.equal(value.maxAgents, 3);
  assert.equal(value.budget.stopAt7d, 50);
  assert.equal(value.budget.resumeAfterMin, defaults.budget.resumeAfterMin);
  assert.equal(value.swarm, false);
  assert.equal(errors.length, 1);
});

test('config: unreadable kit.json is an error and every setting is the default; no kit.json is fine', () => {
  const bad = lib.config(repoWith('{"swarm": true,}'));
  assert.match(bad.errors[0], /not valid JSON/);
  assert.deepEqual(bad.value, defaults);
  assert.match(lib.config(repoWith('[1]')).errors[0], /one JSON object/);
  assert.deepEqual(lib.config(repoWith(null)), { value: defaults, errors: [] });
});

test('lib: parseArgs, AI lines', () => {
  const a = lib.parseArgs(['x', '--fast', '--only', 'lint,test', '--check', 'a', '--check', 'b', '--days', '7'], { lists: ['--only'], multi: ['--check'], values: ['--days'] });
  assert.deepEqual([a._, [...a.flags], a.values['--only'], a.values['--check'], a.values['--days']], [['x'], ['--fast'], ['lint', 'test'], ['a', 'b'], '7']);
  assert.equal(lib.hasAiLine('fix\n\nCo-Authored-By: Claude <noreply@anthropic.com>'), true);
  assert.equal(lib.hasAiLine('fix: claude button'), false);
});
