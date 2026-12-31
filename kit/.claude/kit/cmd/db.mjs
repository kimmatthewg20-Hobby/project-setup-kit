// Database work stays local; live schema changes ship as migration files through CI (the app's CI: db-rehearsal on every push,
// db-apply on main after a backup). Nothing here reaches a live database: every URL must be a local one.
//   node .claude/kit/kit.mjs db status     where database work runs here (Mac: local Supabase in Docker; cloud: PGlite, then a
//                                          work-branch push so CI rehearses) and the next step
//   node .claude/kit/kit.mjs db rehearse [--restore <dump>] [--db-url <local url>]
//                                          on the running local Supabase stack: supabase db reset (with a backup: up to its newest
//                                          migration, then the backup restored, then the pending migrations), then supabase test db.
//                                          The backup: pg_dump of public and supabase_migrations (DUMP_HOW), plain, .sql.gz or -Fc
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
const hostOf = url => { try { return new URL(url).host || url; } catch { return 'that URL'; } };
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
  if (url) say(`local Supabase is running (${hostOf(url)}): \`db rehearse\` (add --restore <dump> to start from a backup)`);
  else if (!has('supabase')) say('no supabase CLI: Kim installs it once (`brew install supabase/tap/supabase`); Docker Desktop too.');
  else say('local Supabase is not running: `supabase start` (Docker Desktop must be open), then `db rehearse`.');
  return 0;
}

// The backup as SQL text (a pg_dump custom-format file is turned into SQL by pg_restore), or throws with the reason.
export function backupSql(file) {
  const buf = readFileSync(file);
  if (buf.subarray(0, 5).toString() !== 'PGDMP') return /\.gz$/.test(file) ? gunzipSync(buf).toString('utf8') : buf.toString('utf8');
  const r = sh('pg_restore', ['--clean', '--if-exists', '--no-owner', '--no-privileges', '-f', '-', file]);
  if (r.status !== 0) throw new Error(`pg_restore could not read it: ${(r.stderr || r.error?.message || '').trim()}`);
  return r.stdout;
}
export const DUMP_HOW = 'pg_dump --clean --if-exists --no-owner --no-privileges -n public -n supabase_migrations "$DB_URL" (plain, gzip or -Fc)';
// The newest migration the backup's history (supabase_migrations.schema_migrations, COPY or INSERT rows) holds, or ''.
export function backupVersion(sql) {
  const versions = [];
  const copy = /^COPY supabase_migrations\.schema_migrations\s*\(([^)]*)\)\s+FROM stdin;\n([\s\S]*?)^\\\.$/m.exec(sql);
  if (copy) {
    const col = copy[1].split(',').map(c => c.trim().replace(/"/g, '')).indexOf('version');
    for (const line of copy[2].split('\n')) if (line) versions.push(line.split('\t')[col]);
  }
  for (const m of sql.matchAll(/^INSERT INTO supabase_migrations\.schema_migrations\s*(?:\(([^)]*)\))?\s*VALUES\s*\('(\d+)'/gim))
    if (!m[1] || /^\s*"?version"?\s*,/.test(m[1])) versions.push(m[2]);
  return versions.filter(v => /^\d+$/.test(v || '')).sort().pop() || '';
}
// The SQL ready to load on the local stack reset up to the backup's newest migration. Supabase's own auth and storage schemas
// are not in it (the reset made them); the public and supabase_migrations schemas stay (with Supabase's default grants), only
// their objects are replaced; a foreign key to auth or storage goes in NOT VALID, since the backup holds no auth users.
export function prepareRestore(sql) {
  if (/^\s*(CREATE|DROP)\s+(TABLE|SCHEMA)\s+(IF\s+EXISTS\s+)?(auth|storage)\b/mi.test(sql))
    throw new Error(`it holds Supabase's own auth or storage schema, which the local stack already has. Make the backup with: ${DUMP_HOW}`);
  const version = backupVersion(sql);
  if (!version) throw new Error(`it has no migration history (supabase_migrations.schema_migrations), so the pending migrations are unknown. Make the backup with: ${DUMP_HOW}`);
  let notValid = 0;
  const out = sql.replace(/^DROP SCHEMA IF EXISTS "?(public|supabase_migrations)"?;\n/gm, '')
    .replace(/^CREATE SCHEMA "?(public|supabase_migrations)"?;$/gm, 'CREATE SCHEMA IF NOT EXISTS $1;')
    .replace(/^COMMENT ON SCHEMA "?public"? IS .*;\n/gm, '')
    .replace(/(ADD\s+CONSTRAINT\s+\S+\s+FOREIGN\s+KEY\s*\([^)]*\)\s+REFERENCES\s+"?(?:auth|storage)"?\.[^;]*?)(\s+NOT\s+VALID)?;/gi,
      (m, head, nv) => { if (nv) return m; notValid++; return `${head} NOT VALID;`; });
  return { sql: out, notValid, version };
}
function restore(url, sql, notValid) {
  const r = sh('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-d', url, '-f', '-'], { input: sql, stdio: ['pipe', 'inherit', 'inherit'] });
  if (r.status !== 0) throw new Error(`psql stopped at the error above. A backup must be made with: ${DUMP_HOW}`);
  if (notValid) say(`${notValid} foreign key(s) to auth or storage added NOT VALID (the backup has no auth users)`);
}
// A dump made with --no-privileges drops the grants Supabase gives its API roles: put them back (RLS still decides the rows).
const REGRANT = `do $$ begin if exists (select 1 from pg_roles where rolname = 'authenticated') then
  grant usage on schema public to anon, authenticated, service_role;
  grant all on all tables in schema public to anon, authenticated, service_role;
  grant all on all sequences in schema public to anon, authenticated, service_role;
  grant all on all routines in schema public to anon, authenticated, service_role;
end if; end $$;`;

function rehearse(root, args) {
  const given = args.values['--db-url'], url = given || localUrl(root), at = given ? ['--db-url', given] : []; // local is the CLI's default target
  if (!url) { console.error('db: local Supabase is not running: `supabase start` first (on the Mac: Docker Desktop open)'); exit(2); }
  if (!isLocalUrl(url)) { console.error(`db: ${hostOf(url)} is not a local database. db rehearse never touches a live one: CI applies migrations.`); exit(2); }
  const step = (what, cmd, a) => { say(what); const r = sh(cmd, a, { cwd: root, stdio: 'inherit' }); if (r.status !== 0) { console.error(`db: FAILED at: ${what}`); exit(1); } };
  const dump = args.values['--restore'];
  if (!dump) step('reset the local database (every migration and seed.sql)', 'supabase', ['db', 'reset', ...at]);
  else {
    if (!existsSync(dump)) { console.error(`db: no backup at ${dump}`); exit(2); }
    let ready;
    try { ready = prepareRestore(backupSql(dump)); } catch (e) { console.error(`db: FAILED at: reading the backup: ${e.message}`); exit(1); }
    step(`reset the local database up to the backup's newest migration (${ready.version})`, 'supabase', ['db', 'reset', '--version', ready.version, ...at]);
    say(`restore ${dump}`);
    try { restore(url, ready.sql, ready.notValid); } catch (e) { console.error(`db: FAILED at: restoring the backup: ${e.message}`); exit(1); }
    if (sh('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-d', url, '-c', REGRANT], { stdio: 'inherit' }).status !== 0) {
      console.error('db: FAILED at: giving the API roles back their grants (see the error above)'); exit(1);
    }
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
