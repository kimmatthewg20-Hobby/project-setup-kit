import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, chmodSync, existsSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { makeRepo, cleanEnv, tempDir, KIT_REPO } from './helpers.mjs';

const { isLocalUrl, STUBS } = await import(join(KIT_REPO, 'kit/.claude/kit/cmd/db.mjs'));

// A fake supabase CLI on PATH: logs its arguments, answers `status -o env` with DB_URL when asked to, fails when told to.
function fakeSupabase({ dbUrl = '', failOn = '' } = {}) {
  const bin = tempDir('fake-supabase-'), log = join(bin, 'calls.log');
  writeFileSync(join(bin, 'supabase'), `#!/bin/sh
echo "$*" >> "${log}"
case "$*" in
  "status -o env") ${dbUrl ? `echo 'DB_URL="${dbUrl}"'; exit 0` : 'exit 1'} ;;
  ${failOn ? `"${failOn}"*) echo "boom" >&2; exit 1 ;;` : ''}
esac
exit 0
`);
  chmodSync(join(bin, 'supabase'), 0o755);
  return { env: cleanEnv({ PATH: `${bin}:${process.env.PATH}` }), calls: () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []) };
}
const MIG = { 'supabase/migrations/20261201000000_notes.sql': 'create table public.notes (id bigint primary key, owner uuid default auth.uid());\nalter table public.notes enable row level security;\n' };

test('db: local URLs only; a live host is refused before anything runs', () => {
  assert.equal(isLocalUrl('postgresql://postgres:postgres@127.0.0.1:54322/postgres'), true);
  assert.equal(isLocalUrl('postgres://postgres@localhost/x'), true);
  assert.equal(isLocalUrl('postgresql://u:p@db.abcd.supabase.co:5432/postgres'), false);
  assert.equal(isLocalUrl('not a url'), false);
  const repo = makeRepo({ files: MIG });
  const fake = fakeSupabase();
  const r = repo.kit(['db', 'rehearse', '--db-url', 'postgresql://u:p@db.abcd.supabase.co:5432/postgres'], { env: fake.env });
  assert.equal(r.rc, 2, r.out);
  assert.match(r.stderr, /never touches a live one/);
  assert.deepEqual(fake.calls(), [], 'nothing ran');
  repo.cleanup();
});

test('db status: says where database work runs (cloud: PGlite and a work branch; Mac: start local Supabase)', () => {
  const repo = makeRepo({ files: MIG });
  const cloud = repo.kit(['db', 'status'], { env: { ...fakeSupabase().env, CLAUDE_CODE_REMOTE: 'true' } });
  assert.equal(cloud.rc, 0, cloud.out);
  assert.match(cloud.stdout, /1 migration file/);
  assert.match(cloud.stdout, /db pglite.*work branch \(never main\)/s);
  const mac = repo.kit(['db', 'status'], { env: fakeSupabase().env });
  assert.match(mac.stdout, /not running: `supabase start`/);
  const up = repo.kit(['db', 'status'], { env: fakeSupabase({ dbUrl: 'postgresql://postgres:postgres@127.0.0.1:54322/postgres' }).env });
  assert.match(up.stdout, /local Supabase is running \(127\.0\.0\.1:54322\)/);
  repo.cleanup();
});

test('db rehearse: reset, then restore, pending migrations and database tests, all on the local stack; a failing step stops it', () => {
  const repo = makeRepo({ files: { ...MIG, 'supabase/tests/notes.test.sql': 'select 1;\n' } });
  const url = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
  let fake = fakeSupabase({ dbUrl: url });
  let r = repo.kit(['db', 'rehearse'], { env: fake.env });
  assert.equal(r.rc, 0, r.out);
  assert.deepEqual(fake.calls(), ['status -o env', 'db reset --local', 'test db']);
  assert.match(r.stdout, /rehearsal passed: 1 migration\(s\), database tests green/);
  fake = fakeSupabase({ dbUrl: url, failOn: 'test db' });
  r = repo.kit(['db', 'rehearse'], { env: fake.env });
  assert.equal(r.rc, 1, r.out);
  assert.match(r.stderr, /FAILED at: database tests/);
  fake = fakeSupabase();
  r = repo.kit(['db', 'rehearse'], { env: fake.env });
  assert.equal(r.rc, 2);
  assert.match(r.stderr, /supabase start/);
  r = repo.kit(['db', 'rehearse', '--restore', 'no-such.sql'], { env: fakeSupabase({ dbUrl: url }).env });
  assert.equal(r.rc, 2, r.out);
  repo.cleanup();
});

// A real Postgres (not root: initdb refuses it) for the restore step: plain SQL, gzip and pg_dump's custom format.
const pgBin = (spawnSync('pg_config', ['--bindir'], { encoding: 'utf8' }).stdout || '').trim();
const noPg = !pgBin || !existsSync(join(pgBin, 'initdb')) || process.getuid?.() === 0;
test('db rehearse --restore: a backup lands in the local database before the pending migrations', { skip: noPg && 'needs Postgres binaries and a non-root user' }, () => {
  const data = tempDir('pg-'), port = String(55000 + Math.floor(Math.random() * 5000));
  assert.equal(spawnSync(join(pgBin, 'initdb'), ['-D', data, '-U', 'postgres', '--auth=trust', '-E', 'UTF8'], { encoding: 'utf8' }).status, 0);
  assert.equal(spawnSync(join(pgBin, 'pg_ctl'), ['-D', data, '-o', `-p ${port} -k ${data} -c listen_addresses=127.0.0.1`, '-w', 'start', '-l', join(data, 'log')]).status, 0);
  try {
    const url = `postgresql://postgres@127.0.0.1:${port}/postgres`;
    const psql = sql => spawnSync('psql', ['-X', '-At', '-d', url, '-c', sql], { encoding: 'utf8' }).stdout.trim();
    const repo = makeRepo({ files: MIG });
    repo.write('backup.sql', 'create table public.kept (id int);\ninsert into public.kept values (1), (2);\n');
    const fake = fakeSupabase();
    const r = repo.kit(['db', 'rehearse', '--db-url', url, '--restore', 'backup.sql'], { env: fake.env });
    assert.equal(r.rc, 0, r.out);
    assert.deepEqual(fake.calls(), [`db reset --db-url ${url}`, `migration up --db-url ${url}`]);
    assert.equal(psql('select count(*) from public.kept'), '2');
    psql('drop table public.kept');
    spawnSync('pg_dump', ['-Fc', '-d', url, '-f', repo.path('custom.dump')]);
    repo.write('broken.sql', 'create table public.half (id int);\nthis is not sql;\n');
    const bad = repo.kit(['db', 'rehearse', '--db-url', url, '--restore', 'broken.sql'], { env: fakeSupabase().env });
    assert.equal(bad.rc, 1, bad.out);
    assert.match(bad.stderr, /FAILED at: restoring the backup/);
    assert.equal(spawnSync('gzip', [repo.path('backup.sql')]).status, 0);
    assert.equal(repo.kit(['db', 'rehearse', '--db-url', url, '--restore', 'backup.sql.gz'], { env: fakeSupabase().env }).rc, 0);
    assert.equal(psql('select count(*) from public.kept'), '2');
    assert.equal(repo.kit(['db', 'rehearse', '--db-url', url, '--restore', 'custom.dump'], { env: fakeSupabase().env }).rc, 0);
    repo.cleanup();
  } finally {
    spawnSync(join(pgBin, 'pg_ctl'), ['-D', data, '-m', 'immediate', 'stop']);
    rmSync(data, { recursive: true, force: true });
  }
});

// PGlite: a stand-in module checks the order and the error report; the real one (KIT_PGLITE: a folder where
// @electric-sql/pglite is installed, as kit CI does) checks that the Supabase stubs and a typical migration run.
function withPglite(repo, real) {
  if (real) { mkdirSync(repo.path('node_modules/@electric-sql'), { recursive: true }); spawnSync('ln', ['-s', join(real, 'node_modules/@electric-sql/pglite'), repo.path('node_modules/@electric-sql/pglite')]); return; }
  repo.write('node_modules/@electric-sql/pglite/package.json', JSON.stringify({ name: '@electric-sql/pglite', type: 'module', exports: { '.': './index.js' } }));
  repo.write('node_modules/@electric-sql/pglite/index.js', `import { appendFileSync } from 'node:fs';
export class PGlite { async exec(sql) { appendFileSync(${JSON.stringify(repo.path('ran.log'))}, sql.slice(0, 40).replace(/\\n/g, ' ') + '\\n'); if (/BROKEN/.test(sql)) throw new Error('syntax error at or near "BROKEN"'); } async close() {} }
`);
}
test('db pglite: the stubs first, then every migration in order; the first failure names its file', () => {
  const repo = makeRepo({ files: { ...MIG, 'supabase/migrations/20261202000000_more.sql': 'alter table public.notes add column body text;\n' } });
  assert.match(repo.kit(['db', 'pglite']).stderr, /PGlite is not installed: .*deps npm @electric-sql\/pglite/);
  withPglite(repo);
  let r = repo.kit(['db', 'pglite']);
  assert.equal(r.rc, 0, r.out);
  const ran = repo.read('ran.log').trim().split('\n');
  assert.equal(ran.length, 3);
  assert.match(ran[0], /^\s*do \$\$ begin/);
  assert.match(ran[1], /^create table public\.notes/);
  assert.match(r.stdout, /all 2 migration\(s\) run in order/);
  repo.write('supabase/migrations/20261203000000_bad.sql', 'BROKEN;\n');
  r = repo.kit(['db', 'pglite']);
  assert.equal(r.rc, 1);
  assert.match(r.stderr, /FAILED at supabase\/migrations\/20261203000000_bad\.sql: syntax error/);
  repo.cleanup();
});

test('db pglite on the real PGlite: Supabase stubs, RLS, policies with auth.uid(), storage, and an extension it lacks', { skip: !process.env.KIT_PGLITE && 'set KIT_PGLITE to a folder with @electric-sql/pglite installed' }, () => {
  const repo = makeRepo({ files: { ...MIG,
    'supabase/migrations/20261202000000_policy.sql': `create policy "own notes" on public.notes for select to authenticated using ((select auth.uid()) = owner);
grant select on public.notes to authenticated;
insert into storage.buckets (id, name) values ('files', 'files');
create policy "own files" on storage.objects for select to authenticated using ((storage.foldername(name))[1] = (select auth.uid())::text);
create table public.profile (id uuid primary key references auth.users (id) on delete cascade, role text default (auth.jwt() ->> 'role'));\n` } });
  withPglite(repo, process.env.KIT_PGLITE);
  let r = repo.kit(['db', 'pglite']);
  assert.equal(r.rc, 0, r.out);
  repo.write('supabase/migrations/20261203000000_trgm.sql', 'create extension if not exists pg_trgm;\n');
  r = repo.kit(['db', 'pglite']);
  assert.equal(r.rc, 1);
  assert.match(r.stderr, /lacks this extension: check this one on the Mac or in CI/);
  assert.ok(STUBS.includes('create role anon'));
  repo.cleanup();
});
