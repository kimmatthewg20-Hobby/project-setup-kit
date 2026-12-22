import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRepo } from './helpers.mjs';

const SUPA = { 'supabase/config.toml': 'project_id = "x"\n' };
const mig = (name, sql) => ({ [`supabase/migrations/${name}.sql`]: sql });
const data = (files, args = []) => {
  const repo = makeRepo({ files: { ...SUPA, ...files } });
  return { repo, r: repo.kit(['data', ...args]) };
};
const expect = (files, rc, re, args) => {
  const { repo, r } = data(files, args);
  assert.equal(r.rc, rc, r.out);
  if (re) for (const x of [].concat(re)) assert.match(r.out, x);
  repo.cleanup();
  return r;
};

// 1. RLS on every new table
test('data: a table created without RLS fails, with file and line', () => {
  expect(mig('0001_a', 'create table public.todos (id int);\n'), 1, /FAIL supabase\/migrations\/0001_a\.sql:1: table public\.todos: created without row level security/);
});

test('data: RLS enabled in a later statement of the same file passes', () => {
  expect(mig('0001_a', 'CREATE TABLE IF NOT EXISTS todos (\n  id int\n);\ncreate index on todos (id);\nALTER TABLE ONLY public.todos ENABLE ROW LEVEL SECURITY;\n'), 0);
});

test('data: quoted identifiers keep their case; unquoted names fold to lower case', () => {
  expect(mig('0001_a', 'create table "public"."Todos" (id int);\nalter table todos enable row level security;\n'), 1, /table public\.Todos/);
  expect(mig('0001_a', 'create table "public"."Todos" (id int);\nalter table public."Todos" enable row level security;\ncreate table Notes (id int);\nalter table "notes" enable row level security;\n'), 0);
});

test('data: RLS in a later migration counts; a later drop clears the table; a later disable fails', () => {
  expect({ ...mig('0001_a', 'create table a (id int);\n'), ...mig('0002_b', 'alter table a add column b int, enable row level security;\n') }, 0);
  expect({ ...mig('0001_a', 'create table a (id int);\n'), ...mig('0002_b', 'drop table if exists a;\n') }, 0);
  expect({ ...mig('0001_a', 'create table a (id int);\nalter table a enable row level security;\n'), ...mig('0002_b', 'alter table a disable row level security;\n') },
    1, /0002_b\.sql:1: table public\.a: row level security is turned off/);
});

test('data: commented-out statements and strings do not count; temp tables and exempt schemas are skipped', () => {
  expect(mig('0001_a', "create table a (id int);\n-- alter table a enable row level security;\n/* alter table a enable row level security; */\nselect 'alter table a enable row level security';\n"), 1, /table public\.a/);
  expect(mig('0001_a', 'create temp table t (id int);\ncreate table private.p (id int);\ncreate table auth.x (id int);\n'), 0);
  expect({ ...mig('0001_a', 'create table private.p (id int);\n'), '.claude/kit.json': JSON.stringify({ data: { rlsExemptSchemas: [] } }) }, 1, /table private\.p/);
});

test('data: a quote inside a $$ function body does not hide the statements after it', () => {
  expect(mig('0001_a', "create function f() returns text as $$ select 'it''s' $$ language sql;\ncreate table a (id int);\nalter table a enable row level security;\n"), 0);
  expect(mig('0001_a', "create function f() returns text as $body$ begin raise notice 'don''t'; end $body$ language plpgsql;\ncreate table a (id int);\n"), 1, /:2: table public\.a/);
});

test('data: Prisma and Drizzle migration SQL is checked too', () => {
  expect({ 'prisma/migrations/20240101_init/migration.sql': 'CREATE TABLE "User" ("id" TEXT NOT NULL);\n' }, 1, /prisma\/migrations\/20240101_init\/migration\.sql:1: table public\.User/);
  expect({ 'drizzle/0000_init.sql': 'CREATE TABLE "users" ("id" serial);\n--> statement-breakpoint\nALTER TABLE "users" ENABLE ROW LEVEL SECURITY;\n' }, 0);
});

// 2. Server secrets in client code
test('data: a service-role key in a use client file fails; a comment in a server file passes', () => {
  expect({ 'src/app/page.tsx': "'use client';\nexport const k = process.env.SUPABASE_SERVICE_ROLE_KEY;\n" }, 1, /FAIL src\/app\/page\.tsx:2: .*SUPABASE_SERVICE_ROLE_KEY/);
  expect({ 'src/lib/admin.ts': '// uses the service_role key: server only\nexport const k = process.env.SUPABASE_SERVICE_ROLE_KEY;\n' }, 0);
});

test('data: the review probe (a client-named file with the service-role key) fails; Supabase client.ts too', () => {
  expect({ 'src/components_client.tsx': 'export const k = process.env.SUPABASE_SERVICE_ROLE_KEY;\n' }, 1, /src\/components_client\.tsx:1/);
  expect({ 'utils/supabase/client.ts': 'const u = process.env.DATABASE_URL;\n' }, 1, /utils\/supabase\/client\.ts:1: .*DATABASE_URL/);
});

test('data: any secret-named env var in client code fails; a comment in a client file and plain constants pass', () => {
  expect({ 'src/pay.tsx': '"use client"\nconst { STRIPE_SECRET_KEY } = process.env;\n' }, 1, /src\/pay\.tsx:2: .*STRIPE_SECRET_KEY/);
  expect({ 'src/form.tsx': "'use client';\n// never put service_role or sb_secret_ here\nconst PASSWORD_MIN = 8;\nconst url = 'https://x.supabase.co';\n" }, 0);
});

test('data: a public-prefixed env name with a secret word fails anywhere; kit.json allowNames lets Kim approve one', () => {
  expect({ '.env.example': 'NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY=\n' }, 1, /\.env\.example:1: .*NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY/);
  expect({ 'src/lib/x.ts': 'export const a = import.meta.env.VITE_API_SECRET;\n' }, 1, /VITE_API_SECRET/);
  expect({ 'src/lib/x.ts': 'export const a = process.env.NEXT_PUBLIC_PASSWORD_RESET_URL;\n', '.claude/kit.json': JSON.stringify({ data: { allowNames: ['NEXT_PUBLIC_PASSWORD_RESET_URL'] } }) }, 0);
});

// 3. .mcp.json
const mcp = servers => ({ '.mcp.json': JSON.stringify({ mcpServers: servers }) });
test('data: a Supabase MCP server needs read_only=true and project_ref', () => {
  expect(mcp({ s: { type: 'http', url: 'https://mcp.supabase.com/mcp?project_ref=abc&read_only=false' } }), 1, /FAIL \.mcp\.json: server "s" \(Supabase\).*read_only=true/);
  expect(mcp({ s: { type: 'http', url: 'https://mcp.supabase.com/mcp?read_only=true' } }), 1, /project_ref/);
  expect(mcp({ s: { type: 'http', url: 'https://mcp.supabase.com/mcp?project_ref=abc&read_only=true' } }), 0);
  expect(mcp({ s: { command: 'npx', args: ['-y', '@supabase/mcp-server-supabase@latest', '--read-only', '--project-ref=abc'] } }), 0);
});

test('data: Neon and Postgres MCP servers need a read-only flag; an unknown database server warns', () => {
  expect(mcp({ n: { type: 'http', url: 'https://mcp.neon.tech/mcp' } }), 1, /server "n" \(Neon\)/);
  expect(mcp({ n: { type: 'http', url: 'https://mcp.neon.tech/mcp?readonly=true&projectId=p' } }), 0);
  expect(mcp({ n: { type: 'http', url: 'https://mcp.neon.tech/mcp', headers: { 'x-read-only': 'true' } } }), 0);
  expect(mcp({ p: { command: 'uvx', args: ['postgres-mcp', '--access-mode=unrestricted'], env: { DATABASE_URI: '${DATABASE_URI}' } } }), 1, /server "p" \(Postgres\)/);
  expect(mcp({ p: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-postgres', 'postgresql://localhost/db'] } }), 0);
  const r = expect(mcp({ q: { command: 'npx', args: ['some-sql-database-mcp'] } }), 0, /WARN \.mcp\.json: server "q"/);
  assert.doesNotMatch(r.out, /FAIL/);
});

test('data: a .mcp.json with a database server turns the check on without other signs of a database', () => {
  const repo = makeRepo({ files: mcp({ n: { type: 'http', url: 'https://mcp.neon.tech/mcp' } }) });
  assert.equal(repo.kit(['data']).rc, 1);
  repo.cleanup();
});

// 4. Production DATABASE_URL in local env files
test('data: a local DATABASE_URL on a production host warns with the name and file only', () => {
  const secret = 'postgresql://app:S3cretPassw0rd@ep-prod-123.us-east-2.aws.neon.tech/db';
  const r = expect({ '.env.local': `DATABASE_URL="${secret}"\nOTHER=1\n`, '.claude/kit.json': JSON.stringify({ data: { prodHosts: ['ep-prod-123'] } }) },
    0, /WARN \.env\.local:1: DATABASE_URL points at a production host/);
  assert.doesNotMatch(r.out, /S3cret|ep-prod-123|app:/);
  expect({ '.env.development.local': 'POSTGRES_URL=postgres://u:p@localhost:5432/dev\n', '.claude/kit.json': JSON.stringify({ data: { prodHosts: ['ep-prod-123'] } }) }, 0);
});

// Modes and gating
test('data --staged checks only staged files', () => {
  const repo = makeRepo({ files: { ...SUPA, ...mig('0001_old', 'create table old (id int);\n') }, commit: true });
  repo.write('supabase/migrations/0002_new.sql', 'create table fresh (id int);\nalter table fresh enable row level security;\n');
  repo.git('add', '-A');
  assert.equal(repo.kit(['data', '--staged']).rc, 0, 'the old unstaged problem is not this commit\'s');
  repo.write('src/c.tsx', "'use client';\nconst k = process.env.SUPABASE_SECRET_KEY;\n");
  assert.equal(repo.kit(['data', '--staged']).rc, 0, 'an unstaged file is not checked');
  repo.git('add', 'src/c.tsx');
  const r = repo.kit(['data', '--staged']);
  assert.equal(r.rc, 1);
  assert.match(r.out, /src\/c\.tsx:2/);
  assert.equal(repo.kit(['data']).rc, 1, 'the whole-repo run still sees the old table');
  repo.cleanup();
});

test('data: the staged copy is checked, not the working file', () => {
  const repo = makeRepo({ files: SUPA, commit: true });
  repo.write('supabase/migrations/0001_a.sql', 'create table a (id int);\n');
  repo.git('add', '-A');
  repo.write('supabase/migrations/0001_a.sql', 'create table a (id int);\nalter table a enable row level security;\n');
  assert.equal(repo.kit(['data', '--staged']).rc, 1);
  repo.cleanup();
});

test('data: off without Supabase, Neon or Postgres; on with a dependency or DATABASE_URL in .env.example', () => {
  const bad = { 'db/migrations/0001_a.sql': 'create table a (id int);\n' };
  const off = makeRepo({ files: bad });
  const r = off.kit(['data']);
  assert.equal(r.rc, 0);
  assert.match(r.out, /no Supabase, Neon or Postgres/);
  off.cleanup();
  for (const sign of [{ 'package.json': '{"dependencies":{"@supabase/supabase-js":"2"}}' }, { 'package.json': '{"dependencies":{"@neondatabase/serverless":"1"}}' },
    { 'package.json': '{"dependencies":{"pg":"8"}}' }, { '.env.example': 'DATABASE_URL=\n' }]) {
    const on = makeRepo({ files: { ...bad, ...sign } });
    assert.equal(on.kit(['data']).rc, 1, JSON.stringify(sign));
    on.cleanup();
  }
});

test('data: rls "off" in kit.json turns rule 1 off only', () => {
  expect({ ...mig('0001_a', 'create table a (id int);\n'), '.claude/kit.json': JSON.stringify({ data: { rls: 'off' } }) }, 0);
});

test('data: outside a git repo it cannot run (exit 2)', async () => {
  const { tempDir, run } = await import('./helpers.mjs');
  const { join } = await import('node:path');
  const { KIT_REPO } = await import('./helpers.mjs');
  const dir = tempDir();
  const r = run(process.execPath, [join(KIT_REPO, 'kit/.claude/kit/kit.mjs'), 'data'], { cwd: dir });
  assert.equal(r.rc, 2, r.out);
});

test('data: the pre-commit hook line runs it on staged files', async () => {
  const { GIT_HOOKS } = await import('../kit/.claude/kit/lib.mjs');
  assert.ok(GIT_HOOKS['pre-commit'].includes('node .claude/kit/kit.mjs data --staged'));
});
