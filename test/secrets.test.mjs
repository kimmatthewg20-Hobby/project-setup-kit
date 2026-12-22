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
