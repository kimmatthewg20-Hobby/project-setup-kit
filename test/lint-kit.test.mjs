// tools/lint-kit.mjs rules that are pure functions.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { KIT_REPO } from './helpers.mjs';
import { oldGuardHits } from '../tools/lint-kit.mjs';

test('lint rule 7: v6.9\'s guard heuristic flags a push or unlock in the updater, and tools/kit.mjs is clear of it', () => {
  assert.deepEqual(oldGuardHits("const r = /^Bash\\(git push\\b/;"), ['reads as a push']);
  assert.deepEqual(oldGuardHits("spawn('git', ['push'])"), ['reads as a push']);
  assert.deepEqual(oldGuardHits('KIT_UNLOCK_DIR'), ['names the unlock key']);
  assert.deepEqual(oldGuardHits("const r = /^Bash\\(git\\x20push\\b/;"), []);
  for (const f of ['tools/kit.mjs', 'tools/migrate.mjs']) assert.deepEqual(oldGuardHits(readFileSync(join(KIT_REPO, f), 'utf8')), [], f);
});
