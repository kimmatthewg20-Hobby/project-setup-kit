import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { makeRepo, cleanEnv } from './helpers.mjs';

test('decide: one line per choice, in the active run\'s folder or the repo memory; --list reads them all; report shows them', () => {
  const repo = makeRepo();
  let r = repo.kit(['decide', 'date-fns over dayjs', '--why', 'already a dependency', '--evidence', 'package.json']);
  assert.equal(r.rc, 0, r.out);
  assert.match(r.stdout, /logged in \.claude\/memory\/decisions\.md/);
  assert.match(repo.read('.claude/memory/decisions.md'), /^# Decisions\n[\s\S]*\n- \d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z · date-fns over dayjs · why: already a dependency · evidence: package\.json\n$/);
  repo.write('.scratch/export/run.json', '{}').write('.claude/state/active-run.json', JSON.stringify({ folder: '.scratch/export' }));
  r = repo.kit(['decide', 'CSV with a · BOM', '--why', 'Excel opens it\nright']);
  assert.match(r.stdout, /logged in \.scratch\/export\/decisions\.md/);
  assert.match(repo.read('.scratch/export/decisions.md'), /· CSV with a - BOM · why: Excel opens it right\n$/, 'one line, the separator kept clear');
  assert.equal(repo.kit(['decide', 'no reason']).rc, 2, 'a choice needs its why');
  const list = repo.kit(['decide', '--list']);
  assert.match(list.stdout, /date-fns over dayjs .*\(\.claude\/memory\/decisions\.md\)\n.*CSV with a - BOM .*\(\.scratch\/export\/decisions\.md\)/);
  const report = repo.kit(['report']);
  assert.match(report.stdout, /## Decisions made without Kim: 2\n- \d{2}-\d{2} \d{2}:\d{2} date-fns over dayjs/);
  repo.cleanup();
});

// The CLI is spawned (not spawnSync): the test's own HTTP server answers in this process.
const kitAsync = (repo, args) => new Promise(ok => {
  const p = spawn(process.execPath, ['.claude/kit/kit.mjs', ...args], { cwd: repo.dir, env: cleanEnv() });
  let out = '';
  p.stdout.on('data', d => (out += d)); p.stderr.on('data', d => (out += d));
  p.on('close', rc => ok({ rc, out }));
});
test('health: waits for 2xx and the new build, exits 1 when it never comes, 2 without a URL; kit.json deploy.healthUrl', async () => {
  let hits = 0, body = 'ok build 1111111';
  const server = createServer((req, res) => { hits++; if (hits < 3) { res.writeHead(503).end('starting'); return; } res.writeHead(200).end(body); });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${server.address().port}/health`;
  const repo = makeRepo();
  try {
    let r = await kitAsync(repo, ['health', url, '--every', '0.05', '--timeout', '5']);
    assert.equal(r.rc, 0, r.out);
    assert.match(r.out, /try 1: HTTP 503[\s\S]*healthy \(HTTP 200\) after 3 tries/);
    r = await kitAsync(repo, ['health', url, '--sha', '22222229abc', '--every', '0.05', '--timeout', '0.3']);
    assert.equal(r.rc, 1, r.out);
    assert.match(r.out, /not build 2222222 yet[\s\S]*not healthy in time/);
    body = 'ok build 2222222';
    repo.write('.claude/kit.json', JSON.stringify({ deploy: { healthUrl: url } }));
    r = await kitAsync(repo, ['health', '--sha', '2222222', '--every', '0.05']);
    assert.equal(r.rc, 0, r.out);
    assert.match(r.out, /build 2222222/);
    repo.write('.claude/kit.json', '{}');
    r = await kitAsync(repo, ['health']);
    assert.equal(r.rc, 2, r.out);
    r = await kitAsync(repo, ['health', 'http://127.0.0.1:1/health', '--every', '0.05', '--timeout', '0.2']);
    assert.equal(r.rc, 1, r.out);
    for (const bad of [['--timeout', 'soon'], ['--every', '0']]) {
      r = await kitAsync(repo, ['health', url, ...bad]);
      assert.equal(r.rc, 2, r.out);
      assert.match(r.out, /takes a number of seconds above 0/);
    }
  } finally { server.close(); repo.cleanup(); }
});
