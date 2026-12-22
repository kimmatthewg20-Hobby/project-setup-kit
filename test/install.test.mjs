import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeRepo, KIT_REPO } from './helpers.mjs';

const VERSION = readFileSync(join(KIT_REPO, 'VERSION'), 'utf8').trim();

test('install: a fresh repo gets every manifest file and the kit version', () => {
  const repo = makeRepo();
  const manifest = JSON.parse(readFileSync(join(KIT_REPO, 'kit/.claude/kit/manifest.json'), 'utf8'));
  for (const f of Object.keys(manifest.files)) assert.ok(repo.exists(f), f);
  assert.equal(JSON.parse(repo.read('.claude/kit.json')).version, VERSION);
  assert.equal(repo.install(['--check']).rc, 0);
  repo.write('.claude/kit/stacks.mjs', '// changed\n');
  assert.equal(repo.install(['--check']).rc, 1);
  repo.cleanup();
});

test('install: refuses to downgrade a repo with a newer kit (nothing written)', () => {
  const repo = makeRepo({ install: false });
  repo.write('.claude/kit.json', '{"version": "99.0"}\n');
  const r = repo.install();
  assert.equal(r.rc, 2);
  assert.match(r.stderr, /newer than this kit/);
  assert.equal(repo.exists('.claude/kit/kit.mjs'), false);
  assert.equal(repo.read('.claude/kit.json'), '{"version": "99.0"}\n');
  repo.cleanup();
});

test('install: refuses to overwrite a kit.json it cannot parse (D-1)', () => {
  const repo = makeRepo({ install: false });
  const text = '{"swarm": true, "install": {"allowPackages": ["npm:x"]},}\n';
  repo.write('.claude/kit.json', text);
  const r = repo.install();
  assert.equal(r.rc, 2);
  assert.match(r.stderr, /not valid JSON/);
  assert.equal(repo.read('.claude/kit.json'), text);
  assert.equal(repo.exists('.claude/hooks/guard.mjs'), false);
  repo.cleanup();
});

test('install: keeps the repo\'s learned checks, seeding them from the v6 location', () => {
  const repo = makeRepo({ install: false });
  const v6 = '{"rules": [{"id": "old-rule"}]}\n';
  repo.write('scripts/learned-checks.json', v6);
  assert.equal(repo.install().rc, 0);
  assert.equal(repo.read('.claude/learned-checks.json'), v6);
  repo.write('.claude/learned-checks.json', '{"rules": [{"id": "new-rule"}]}\n');
  assert.match(repo.install().stdout, /KEPT +\.claude\/learned-checks\.json/);
  assert.match(repo.read('.claude/learned-checks.json'), /new-rule/);
  repo.cleanup();
});
