// tools/lint-kit.mjs rules that are pure functions.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { KIT_REPO } from './helpers.mjs';
import { spawnSync } from 'node:child_process';
import { oldGuardHits, oneSourceHits } from '../tools/lint-kit.mjs';

test('lint rule 7: v6.9\'s guard heuristic flags a push or unlock in the updater, and tools/kit.mjs is clear of it', () => {
  assert.deepEqual(oldGuardHits("const r = /^Bash\\(git push\\b/;"), ['reads as a push']);
  assert.deepEqual(oldGuardHits("spawn('git', ['push'])"), ['reads as a push']);
  assert.deepEqual(oldGuardHits('KIT_UNLOCK_DIR'), ['names the unlock key']);
  assert.deepEqual(oldGuardHits("const r = /^Bash\\(git\\x20push\\b/;"), []);
  for (const f of ['tools/kit.mjs', 'tools/migrate.mjs']) assert.deepEqual(oldGuardHits(readFileSync(join(KIT_REPO, f), 'utf8')), [], f);
});

test('lint rule 8: one source for numbers: the version, a default, an unlock lifetime; prose lifetimes must match LIFE', () => {
  const ctx = { version: '7.3', defaults: { budget: { stopAt7d: 90 }, maxAgents: 5 }, life: { authorizeMin: 30, setupMin: 120, sessionMin: 180 } };
  const hits = (rel, text) => oneSourceHits(rel, text, ctx);
  assert.equal(hits('kit/.claude/kit/cmd/run.mjs', "nextOf(run, { budget = { stopAt7d: 90 } })").length, 1, 'a default retold in code');
  assert.equal(hits('kit/.claude/hooks/statusline.mjs', "`swarm ${kit.maxAgents || 5}`").length, 1, 'a default as a fallback');
  assert.equal(hits('kit/.claude/kit/defaults.json', '"stopAt7d": 90').length, 0, 'its home');
  assert.equal(hits('kit/.claude/hooks/prompt.mjs', 'now - s.seenAt < 3 * 60 * 60 * 1000').length, 1, 'the session lifetime');
  assert.equal(hits('kit/.claude/kit/cmd/push-gate.mjs', 'Date.now() - a.authorizeAt < 30 * 60 * 1000').length, 1);
  assert.equal(hits('kit/.claude/hooks/unlock.mjs', 'export const LIFE = { authorizeMin: 30 }; 3 * 60 * 60 * 1000').length, 0, 'its home');
  assert.equal(hits('README.md', 'Kit v7.3 is out').length, 1, 'the version outside VERSION and CHANGELOG');
  assert.equal(hits('CHANGELOG.md', '## 7.3').length, 0);
  assert.equal(hits('tools/kit.mjs', "cmpVersion(cfg.version, '7.3') < 0; // since 7.3").length, 0, 'a comparison is a threshold, not the version');
  assert.equal(hits('kit/.claude/kit/GUIDE.md', '| "push it, I authorize" | x | This message (30 minutes at most) |').length, 0);
  assert.equal(hits('SKILL.md', 'unlock for 5 hours when Kim\'s message starts `/project-setup`').length, 1, 'a lifetime in prose that LIFE does not hold');
  assert.equal(hits('docs/x.md', 'a sync every 3 hours').length, 0, 'other hours are not lifetimes');
  assert.equal(hits('README.md', 'All 140 unit tests and 1060/1060 guard cases pass.').length, 1, 'a test count in a doc');
});

test('lint rule 8: the kit as shipped has no retold numbers (guard.mjs aside until F1 moves its two lifetimes)', () => {
  const r = spawnSync(process.execPath, [join(KIT_REPO, 'tools/lint-kit.mjs')], { encoding: 'utf8' });
  assert.doesNotMatch(r.stdout, /one source/, r.stdout);
});
