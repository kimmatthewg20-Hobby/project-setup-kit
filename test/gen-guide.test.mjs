import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rows, guideText, GUIDE } from '../tools/gen-guide.mjs';

const KIT_DIR = join(dirname(fileURLToPath(import.meta.url)), '../kit/.claude/kit');
const read = f => JSON.parse(readFileSync(join(KIT_DIR, f), 'utf8'));

test('gen-guide: one row per kit.json key, defaults and allowed values taken from defaults.json and the schema', () => {
  const r = rows(), defaults = read('defaults.json'), schema = read('kit.schema.json');
  assert.ok(r.includes(`| \`maxAgents\` | \`${defaults.maxAgents}\` | ${schema.properties.maxAgents.minimum}-${schema.properties.maxAgents.maximum} | Workers at once in swarm mode. |`));
  assert.ok(r.some(l => l.startsWith(`| \`feature.afterGrill\` | \`${defaults.feature.afterGrill}\` | ${schema.properties.feature.properties.afterGrill.enum.join(', ')} |`)));
  const leaves = (props, n = 0) => Object.values(props).reduce((a, s) => a + (s.properties || s.patternProperties
    ? leaves(s.properties || {}) + Object.keys(s.patternProperties || {}).length : 1), n);
  assert.equal(r.length, leaves(schema.properties));
});

test('gen-guide: the shipped GUIDE.md table is current', () => {
  assert.equal(readFileSync(GUIDE, 'utf8'), guideText());
});

test('gen-guide: a key\'s text comes from its schema description; a key without one stops the build', () => {
  const schema = { properties: { swarm: { type: 'boolean', description: 'Workers in parallel.' }, loops: { type: 'object', properties: { fixRounds: { type: 'integer', minimum: 1, maximum: 9 } } } } };
  assert.throws(() => rows(schema, { swarm: false, loops: { fixRounds: 3 } }), /no description for loops\.fixRounds/);
  schema.properties.loops.properties.fixRounds.description = 'Rounds.';
  assert.deepEqual(rows(schema, { swarm: false, loops: { fixRounds: 3 } }), ['| `swarm` | `false` | true, false | Workers in parallel. |', '| `loops.fixRounds` | `3` | 1-9 | Rounds. |']);
});
