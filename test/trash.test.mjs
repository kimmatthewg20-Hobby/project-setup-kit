import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { makeRepo } from './helpers.mjs';

test('trash: a file moves to .trash/ (undoable); gitignored build output is deleted at once', () => {
  const repo = makeRepo({ files: { '.gitignore': 'test-results/\n.trash/\n', 'src/old.ts': 'x\n' }, commit: true });
  repo.write('test-results/run.log', 'log\n');
  const r = repo.kit(['trash', 'src/old.ts', 'test-results']);
  assert.equal(r.rc, 0, r.out);
  assert.equal(repo.exists('src/old.ts'), false);
  assert.equal(repo.exists('test-results'), false);
  assert.match(r.stdout, /deleted test-results \(generated output\)/);
  const kept = readdirSync(repo.path('.trash'));
  assert.equal(kept.length, 1);
  assert.match(kept[0], /src__old\.ts$/);
  assert.equal(repo.kit(['trash', '--empty']).rc, 0);
  assert.deepEqual(readdirSync(repo.path('.trash')), []);
  repo.cleanup();
});

test('trash: .env files, .git and paths outside the repo are refused (exit 1)', () => {
  const repo = makeRepo({ files: { '.env': 'X=1\n' } });
  for (const p of ['.env', '.git', '../elsewhere']) assert.equal(repo.kit(['trash', p]).rc, 1, p);
  assert.equal(repo.exists('.env'), true);
  repo.cleanup();
});

test('trash: no paths is a usage error (exit 2)', () => {
  const repo = makeRepo();
  assert.equal(repo.kit(['trash']).rc, 2);
  repo.cleanup();
});

test('trash: the kit itself is refused, also a folder that holds it (V-SEC-4); a verify skill and app files still go', () => {
  const repo = makeRepo({ files: { '.gitignore': '.trash/\n', 'src/a.ts': 'x\n', '.claude/skills/verify-app/SKILL.md': 'x\n' }, commit: true });
  repo.write('.githooks/pre-push', 'x\n');
  for (const p of ['.claude', '.githooks', '.claude/hooks', '.claude/settings.json', '.claude/kit/lib.mjs', 'CLAUDE.md', '.github',
    '.claude/skills', '.gitignore', '.claude/../.claude', '.husky']) {
    const r = repo.kit(['trash', p]);
    assert.equal(r.rc, 1, `${p}: ${r.out}`);
    assert.match(r.stderr, /refused/, p);
  }
  assert.equal(repo.exists('.claude/hooks/guard.mjs') && repo.exists('.githooks/pre-push'), true);
  assert.equal(repo.kit(['trash', '.claude/skills/verify-app', 'src/a.ts']).rc, 0);
  assert.equal(repo.exists('.claude/skills/verify-app') || repo.exists('src/a.ts'), false);
  repo.cleanup();
});
