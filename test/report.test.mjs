import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRepo, tempDir, run, KIT_REPO } from './helpers.mjs';
import { join } from 'node:path';

test('report: tickets shipped, blocked tickets and floor exceptions are listed', () => {
  const repo = makeRepo({ commit: true });
  repo.write('.scratch/csv/issues/01-export.md', 'Export CSV\nStatus: done\n').write('src/csv.ts', 'export {};\n');
  repo.commit('01: Export CSV\n\nFloor-exception: silenced-checker src/csv.ts - generated types are wrong');
  repo.write('.scratch/csv/issues/02-import.md', 'Import CSV\nStatus: blocked (needs the API key)\n');
  repo.commit('plan: import');
  const r = repo.kit(['report', '--days', '1']);
  assert.equal(r.rc, 0, r.out);
  assert.match(r.stdout, /## Shipped: 1 ticket\(s\)/);
  assert.match(r.stdout, /- csv 01 Export CSV/);
  assert.match(r.stdout, /## Blocked: 1\n- csv\/02-import: needs the API key/);
  assert.match(r.stdout, /Floor-exception\): 1/);
  assert.match(r.stdout, /1 plan/);
  repo.cleanup();
});

test('report: --save writes the page to .claude/state/reports/', () => {
  const repo = makeRepo({ commit: true });
  const r = repo.kit(['report', '--save']);
  assert.equal(r.rc, 0);
  assert.match(r.stdout, /saved: \.claude\/state\/reports\/\d{4}-\d\d-\d\d\.md/);
  repo.cleanup();
});

test('report: outside a git repo it cannot run (exit 2)', () => {
  const r = run(process.execPath, [join(KIT_REPO, 'kit/.claude/kit/kit.mjs'), 'report'], { cwd: tempDir() });
  assert.equal(r.rc, 2);
});
