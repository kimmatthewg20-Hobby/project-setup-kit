import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { KIT_REPO } from './helpers.mjs';

const { policy, rulesText, RULES } = await import(join(KIT_REPO, 'tools/gen-policy.mjs'));
const { MIGRATIONS, NEW_PRODUCTION_LINE } = await import(join(KIT_REPO, 'tools/migrate.mjs'));
const settings = () => JSON.parse(readFileSync(join(KIT_REPO, 'merge/settings.json'), 'utf8'));

test('policy: the shipped rules/kit.md block is current, and says what the hooks enforce', () => {
  assert.equal(readFileSync(RULES, 'utf8'), rulesText());
  const p = policy();
  assert.match(p, /\*\*Always\*\*[\s\S]*\*\*Ask first\*\*[\s\S]*\*\*Never\*\*/);
  assert.match(p, /- a plain `git push`/);
  assert.match(p, /live commands: supabase db push, .*vercel deploy, .*wrangler deploy/);
  assert.match(p, /connector tools for live SQL and migrations, deploys, database branches, project changes, deletes/);
  assert.match(p, /Never[\s\S]*gh writes, rustup run, curl to the GitHub API, the PowerShell tool, reading \.env files and keys, editing the kit's own files/);
  assert.match(p, /connector tools for money, credentials and secrets, raw API, DNS and protection, project deletes, GitHub repo writes/);
  for (const l of p.split('\n')) assert.ok(l.length <= 300, `line over 300: ${l.slice(0, 60)}`);
});

test('policy: it follows settings.json (a deny group gone from settings leaves the text)', () => {
  const s = settings();
  s.permissions.deny = s.permissions.deny.filter(d => !/buy_|confirm_cost|spending/.test(d) && d !== 'PowerShell');
  const p = policy(s);
  assert.doesNotMatch(p, /money|PowerShell/);
  assert.match(p, /credentials and secrets/);
});

test('migration: CLAUDE.md\'s old production line (word for word) now says CI applies migrations; an edited line stays', () => {
  const old = '- Production data and services: dev or local database only. Kim applies production migrations.';
  assert.ok(readFileSync(join(KIT_REPO, 'templates/CLAUDE.md'), 'utf8').includes(NEW_PRODUCTION_LINE), 'the template and the migration say the same');
  const m = MIGRATIONS.find(x => x.id === 'claude-md-production-line');
  assert.ok(m && !m.legacy, 'runs on every update');
  const files = { 'CLAUDE.md': `# App\n\n## Never touch\n${old}\n- src/legacy/ (frozen)\n` }, said = [];
  const io = { exists: r => r in files, read: r => files[r], write: (r, t) => { files[r] = t; }, say: (a, b) => said.push(`${a} ${b}`) };
  m.run(io);
  assert.equal(files['CLAUDE.md'], `# App\n\n## Never touch\n${NEW_PRODUCTION_LINE}\n- src/legacy/ (frozen)\n`);
  m.run(io);
  assert.equal(said.length, 1, 'once');
  files['CLAUDE.md'] = `${old} Except the seed script.\n`;
  m.run(io);
  assert.equal(files['CLAUDE.md'], `${old} Except the seed script.\n`, 'Kim\'s own wording is his');
});
