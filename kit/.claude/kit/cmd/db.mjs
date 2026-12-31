// Database work stays local; live schema changes ship as migration files through CI (the app's CI: db-rehearsal on every push,
// db-apply on main after a backup). Nothing here reaches a live database: every URL must be a local one.
//   node .claude/kit/kit.mjs db status     where database work runs here (Mac: local Supabase in Docker; cloud: PGlite, then a
//                                          work-branch push so CI rehearses) and the next step
//   node .claude/kit/kit.mjs db rehearse [--restore <dump>] [--db-url <local url>]
//                                          on the running local Supabase stack: supabase db reset, then the backup restored (plain
//                                          SQL, .sql.gz or pg_dump custom format), the pending migrations applied, supabase test db
//   node .claude/kit/kit.mjs db pglite     every migration in supabase/migrations on an in-memory PGlite with Supabase's roles, auth
//                                          and storage stubbed: no Docker, seconds (needs @electric-sql/pglite as a dev dependency)
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { exit, parseArgs, repoRoot } from '../lib.mjs';
import { LOCAL_HOST } from '../danger.mjs';

const MIGRATIONS = 'supabase/migrations';
const sh = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...opts });
const say = msg => console.log(`db: ${msg}`);
export const isLocalUrl = url => { try { return LOCAL_HOST.test(new URL(url).hostname); } catch { return false; } };
export const migrationFiles = root => (existsSync(join(root, MIGRATIONS)) ? readdirSync(join(root, MIGRATIONS)).filter(f => f.endsWith('.sql')).sort() : []);

// Supabase's own objects a migration may lean on, stubbed for PGlite: the API roles, auth.users and its helpers, storage.
export const STUBS = `
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema if not exists auth; create schema if not exists storage; create schema if not exists extensions;
create table if not exists auth.users (id uuid primary key default gen_random_uuid(), email text, phone text,
  raw_user_meta_data jsonb default '{}'::jsonb, raw_app_meta_data jsonb default '{}'::jsonb, created_at timestamptz default now(), updated_at timestamptz);
create or replace function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
create or replace function auth.role() returns text language sql stable as $f$ select nullif(current_setting('request.jwt.claim.role', true), '') $f$;
create or replace function auth.jwt() returns jsonb language sql stable as $f$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $f$;
create table if not exists storage.buckets (id text primary key, name text, owner uuid, public boolean default false, file_size_limit bigint,
  allowed_mime_types text[], created_at timestamptz default now(), updated_at timestamptz);
create table if not exists storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id), name text,
  owner uuid, metadata jsonb, created_at timestamptz default now(), updated_at timestamptz, last_accessed_at timestamptz);
create or replace function storage.foldername(name text) returns text[] language sql immutable as $f$ select string_to_array(name, '/') $f$;
`;

// The local stack's database URL from `supabase status`, or ''.
function localUrl(root) {
  const r = sh('supabase', ['status', '-o', 'env'], { cwd: root });
  return r.status === 0 ? ((r.stdout.match(/^DB_URL="?([^"\n]+)"?$/m) || [])[1] || '') : '';
}

function status(root) {
  const cloud = process.env.CLAUDE_CODE_REMOTE === 'true', ci = process.env.CI === 'true';
  const has = cmd => sh(cmd, ['--version']).status === 0;
  const n = migrationFiles(root).length;
  say(`${n} migration file(s) in ${MIGRATIONS}${existsSync(join(root, 'supabase/tests')) ? ', database tests in supabase/tests' : ''}`);
  if (ci) return say('CI: supabase start, then `db rehearse` (with the newest backup when the workflow restores one)'), 0;
  if (cloud) {
    say('cloud session: no Docker here. Check the SQL with `db pglite`, then push a work branch (never main): CI rehearses the migrations on a fresh Supabase. Kim moves it to main on his Mac.');
    return 0;
  }
  const url = localUrl(root);
  if (url) say(`local Supabase is running (${new URL(url).host}): \`db rehearse\` (add --restore <dump> to start from a backup)`);
  else if (!has('supabase')) say('no supabase CLI: Kim installs it once (`brew install supabase/tap/supabase`); Docker Desktop too.');
  else say('local Supabase is not running: `supabase start` (Docker Desktop must be open), then `db rehearse`.');
  return 0;
}

function restore(url, file) {
  const buf = readFileSync(file);
  if (buf.subarray(0, 5).toString() === 'PGDMP') {
    const r = sh('pg_restore', ['--clean', '--if-exists', '--no-owner', '--no-privileges', '--exit-on-error', '-d', url, file], { stdio: 'inherit' });
    return r.status === 0;
  }
  const sql = /\.gz$/.test(file) ? gunzipSync(buf).toString('utf8') : buf.toString('utf8');
  const r = sh('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-d', url, '-f', '-'], { input: sql, stdio: ['pipe', 'inherit', 'inherit'] });
  return r.status === 0;
}
// A dump made with --no-privileges drops the grants Supabase gives its API roles: put them back (RLS still decides the rows).
const REGRANT = `do $$ begin if exists (select 1 from pg_roles where rolname = 'authenticated') then
  grant usage on schema public to anon, authenticated, service_role;
  grant all on all tables in schema public to anon, authenticated, service_role;
  grant all on all sequences in schema public to anon, authenticated, service_role;
  grant all on all routines in schema public to anon, authenticated, service_role;
end if; end $$;`;

function rehearse(root, args) {
  const given = args.values['--db-url'], url = given || localUrl(root), at = given ? ['--db-url', given] : ['--local'];
  if (!url) { console.error('db: local Supabase is not running: `supabase start` first (on the Mac: Docker Desktop open)'); exit(2); }
  if (!isLocalUrl(url)) { console.error(`db: ${new URL(url).host} is not a local database. db rehearse never touches a live one: CI applies migrations.`); exit(2); }
  const step = (what, cmd, a) => { say(what); const r = sh(cmd, a, { cwd: root, stdio: 'inherit' }); if (r.status !== 0) { console.error(`db: FAILED at: ${what}`); exit(1); } };
  step('reset the local database (every migration and seed.sql)', 'supabase', ['db', 'reset', ...at]);
  const dump = args.values['--restore'];
  if (dump) {
    if (!existsSync(dump)) { console.error(`db: no backup at ${dump}`); exit(2); }
    say(`restore ${dump}`);
    if (!restore(url, dump)) { console.error('db: FAILED at: restoring the backup (see the error above)'); exit(1); }
    sh('psql', ['-X', '-q', '-d', url, '-c', REGRANT], { stdio: 'inherit' });
    step('apply the migrations the backup does not have yet', 'supabase', ['migration', 'up', ...at]);
  }
  if (existsSync(join(root, 'supabase/tests'))) step('database tests (supabase test db)', 'supabase', ['test', 'db', ...(given ? at : [])]);
  say(`rehearsal passed: ${migrationFiles(root).length} migration(s)${dump ? ' on top of the backup' : ''}${existsSync(join(root, 'supabase/tests')) ? ', database tests green' : ''}`);
  return 0;
}

async function pglite(root) {
  const files = migrationFiles(root);
  if (!files.length) { say(`no migrations in ${MIGRATIONS}`); return 0; }
  let PGlite;
  try { ({ PGlite } = await import(pathToFileURL(createRequire(join(root, 'package.json')).resolve('@electric-sql/pglite')).href)); }
  catch { console.error('db: PGlite is not installed: `node .claude/kit/kit.mjs deps npm @electric-sql/pglite --why "migration check without Docker"`, then `npm i -D @electric-sql/pglite`'); exit(2); }
  const db = new PGlite();
  try {
    await db.exec(STUBS);
    for (const f of files) {
      try { await db.exec(readFileSync(join(root, MIGRATIONS, f), 'utf8')); }
      catch (e) {
        const ext = /extension "[^"]+" is not available/.test(e.message);
        console.error(`db: FAILED at ${MIGRATIONS}/${f}: ${e.message}${ext ? ' (PGlite lacks this extension: check this one on the Mac or in CI)' : ''}`);
        return 1;
      }
    }
  } finally { await db.close(); }
  say(`pglite: all ${files.length} migration(s) run in order. Policies, grants and data are not tested here: CI's rehearsal on a fresh Supabase does that.`);
  return 0;
}

export async function main(argv) {
  const args = parseArgs(argv, { values: ['--restore', '--db-url'] });
  const root = repoRoot() || process.cwd();
  const sub = args._[0] || 'status';
  if (sub === 'status') return status(root);
  if (sub === 'rehearse') return rehearse(root, args);
  if (sub === 'pglite') return pglite(root);
  console.error('usage: node .claude/kit/kit.mjs db <status|rehearse [--restore <dump>]|pglite>');
  exit(2);
}
