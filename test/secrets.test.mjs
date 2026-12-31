import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRepo } from './helpers.mjs';

test('secrets: a staged key is refused, its value never printed', () => {
  const repo = makeRepo({ commit: true });
  const key = `AKIA${'Q'.repeat(16)}`;
  repo.write('src/cfg.ts', `export const k = "${key}";\n`);
  repo.git('add', '-A');
  const r = repo.kit(['secrets']);
  assert.equal(r.rc, 1);
  assert.match(r.stderr, /src\/cfg\.ts:1: AWS access key/);
  assert.doesNotMatch(r.out, new RegExp(key));
  repo.cleanup();
});

test('secrets: a staged .env file is refused; .env.example is fine', () => {
  const repo = makeRepo({ commit: true });
  repo.write('.env', 'X=1\n').write('.env.example', 'X=\n');
  repo.git('add', '-f', '.env', '.env.example');
  const r = repo.kit(['secrets']);
  assert.equal(r.rc, 1);
  assert.match(r.stderr, /\.env: secret file/);
  assert.doesNotMatch(r.stderr, /\.env\.example/);
  repo.cleanup();
});

test('secrets: clean staged files pass', () => {
  const repo = makeRepo({ commit: true });
  repo.write('src/a.ts', 'export const a = 1;\n');
  repo.git('add', '-A');
  assert.equal(repo.kit(['secrets']).rc, 0);
  repo.cleanup();
});

const jwt = payload => `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.c2lnbmF0dXJlLXBhcnQtaGVyZQ`;

test('secrets: an in-line "secret-scan: allow" waives nothing (S-6)', () => {
  const repo = makeRepo({ commit: true });
  repo.write('src/k.ts', `export const k = "sb_secret_${'a'.repeat(30)}"; // secret-scan: allow\n`);
  repo.git('add', '-A');
  const r = repo.kit(['secrets']);
  assert.equal(r.rc, 1);
  assert.match(r.stderr, /src\/k\.ts:1: Supabase secret/);
  repo.cleanup();
});

test('secrets: a service_role JWT is caught by its decoded role; an anon key passes (S-6)', () => {
  const repo = makeRepo({ commit: true });
  repo.write('src/admin.ts', `createClient(url, "${jwt({ iss: 'supabase', ref: 'abc', role: 'service_role' })}");\n`);
  repo.write('src/anon.ts', `createClient(url, "${jwt({ iss: 'supabase', ref: 'abc', role: 'anon' })}");\n`);
  repo.git('add', '-A');
  const r = repo.kit(['secrets']);
  assert.equal(r.rc, 1);
  assert.match(r.stderr, /src\/admin\.ts:1: Supabase service_role key/);
  assert.doesNotMatch(r.stderr, /anon\.ts/);
  repo.cleanup();
});

test('secrets: a <name>_live_ / _secret_ / _prod_ key is caught; snake_case names that only look alike pass', () => {
  const repo = makeRepo({ commit: true });
  const key = (word, kind, tail) => [word, kind, tail].join('_'); // built here, so no key sits in the kit's own files
  repo.write('src/sms.ts', `export const k = "${key('sms', 'live', 'BENCHCANARY_7f3a9c2e5d1b4a8f')}";\n`);
  repo.write('src/mail.ts', `const m = '${key('mailer', 'secret', 'aZ' + 'qRtYuIoPlKjHgFdS')}';\n`);
  repo.write('src/pay.py', `TOKEN = "${key('acme', 'prod', '4f9e2c7a1b3d5e6f')}"\n`);
  repo.write('src/flags.ts', 'export const is_live_streaming_enabled_flag = true;\nconst use_prod_database_connection_pool = 1;\nlet has_secret_question_answer_set_v2 = false;\n');
  repo.git('add', '-A');
  const r = repo.kit(['secrets']);
  assert.equal(r.rc, 1);
  assert.match(r.stderr, /src\/sms\.ts:1: live API key/);
  assert.match(r.stderr, /src\/mail\.ts:1: secret API key/);
  assert.match(r.stderr, /src\/pay\.py:1: prod API key/);
  assert.doesNotMatch(r.stderr, /flags\.ts/);
  assert.doesNotMatch(r.out, /7f3a9c2e5d1b4a8f/);
  repo.cleanup();
});

test('secrets: a test database URL in a CI workflow on localhost or a service container passes; elsewhere or remote it is refused', () => {
  const repo = makeRepo({ commit: true });
  const url = (host, pw = 'postgres') => ['postgres', '://postgres:', pw, '@', host].join(''); // built here: no URL with a password in the kit's files
  repo.write('.github/workflows/ci.yml', [
    `          DATABASE_URL: ${url('localhost:5432/app_test')}`,
    `          TEST_DB: ${url('127.0.0.1:54322/postgres', 'test-password')}`,
    `          SVC_DB: ${url('postgres:5432/app')}`,
    `          V6_DB: ${url('[::1]:5432/app')}`,
  ].join('\n') + '\n');
  repo.write('.github/workflows/deploy.yml', `          LIVE: ${url('db.abcdefghij.supabase.co:5432/postgres', 'realLookingPw42')}\n          BOTH: ${url('localhost/x')} ${url('aws-0.pooler.supabase.com/y')}\n`);
  repo.write('src/db.ts', `export const u = "${url('localhost:5432/app')}";\n`);
  repo.write('ci/workflows/ci.yml', `x: ${url('localhost/app')}\n`);
  repo.git('add', '-A');
  const r = repo.kit(['secrets']);
  assert.equal(r.rc, 1, r.out);
  assert.doesNotMatch(r.stderr, /\.github\/workflows\/ci\.yml/, 'CI test databases are no secret');
  assert.match(r.stderr, /\.github\/workflows\/deploy\.yml:1: database URL with a password/);
  assert.match(r.stderr, /\.github\/workflows\/deploy\.yml:2: database URL with a password/, 'one remote URL on the line is enough');
  assert.match(r.stderr, /src\/db\.ts:1: database URL with a password/, 'only workflow files');
  assert.match(r.stderr, /ci\/workflows\/ci\.yml:1:/, 'only .github/workflows/');
  assert.doesNotMatch(r.out, /realLookingPw42/);
  repo.write('.github/workflows/deploy.yml', 'x: 1\n').write('src/db.ts', 'x\n').write('ci/workflows/ci.yml', 'x\n');
  repo.git('add', '-A');
  assert.equal(repo.kit(['secrets']).rc, 0, 'the CI workflow alone passes');
  repo.cleanup();
});
