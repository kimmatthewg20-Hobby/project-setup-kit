import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { makeRepo, run, cleanEnv, tempDir, underFakeClaude, asKim, KIT_REPO } from './helpers.mjs';

const bug = await import(join(KIT_REPO, 'kit/.claude/kit/cmd/bug.mjs'));
// Fake secrets are built here, so no file in the kit repo holds a token-shaped string.
const GH = `gh${'p'}_${'a1B2'.repeat(9)}`, SK = `sk-${'ant-'}${'x9'.repeat(14)}`, AGE = `AGE-SECRET-KEY-${'1QZ'.repeat(10)}`;
const JWT = `eyJ${'hbGciOiJI'}.eyJ${'yb2xlIjoic2Vydmlj'}.sig_part`;
const PEM = `-----BEGIN ${'PRIVATE'} KEY-----\nMIIE\nabc\n-----END ${'PRIVATE'} KEY-----`;
const SHA = '2aa680b014cf15a9f622343693ae4983f7788b28', SUM = 'a'.repeat(64);
const draft = (o = {}) => Object.entries({ title: 'guard blocks git status', area: 'guard', expected: 'git status runs (GUIDE section 4)',
  actual: 'blocked as git-history', tried: 'none', command: 'git status', error: '[git-history] BLOCKED by project guard', ...o })
  .map(([k, v]) => `${k}:${k === 'command' || k === 'error' ? '\n' : ' '}${v}`).join('\n');
const reports = repo => { try { return readdirSync(repo.path(bug.DIR)).filter(f => f.endsWith('.md')); } catch { return []; } };

test('bug mask: tokens, JWTs, keys, URL passwords, secret-named values, flags and env values; hashes, plain words and paths stay', () => {
  const env = { DB_PASSWORD: 'Very$ecret-99', PWD: '/work/app', HOME_DIR: '/x' };
  const text = [`token ${GH} and ${SK}`, JWT, PEM, AGE, 'DATABASE_URL=postgres://postgres:hunter22@localhost:54322/postgres',
    'password: "pa55word!"', 'api_key=abcd1234', '--password hunter2222 --token=zzzz9999 --port 5432', 'Authorization: Bearer abcdefghijklmnop1234',
    'the value Very$ecret-99 leaked', `commit ${SHA} checksum ${SUM}`, 'author: Kim', 'cwd /work/app', '/home/kim/repo/file.js'].join('\n');
  const m = bug.mask(text, { env, home: '/home/kim' });
  for (const s of [GH, SK, JWT, 'MIIE', AGE, 'hunter22', 'pa55word', 'abcd1234', 'hunter2222', 'zzzz9999', 'abcdefghijklmnop1234', 'Very$ecret-99'])
    assert.ok(!m.includes(s), `${s} masked in:\n${m}`);
  for (const s of [SHA, SUM, 'author: Kim', 'cwd /work/app', '--port 5432', '~/repo/file.js', 'postgres://postgres:[masked]@localhost:54322/postgres', '[masked: JWT]', '[masked: private key]'])
    assert.ok(m.includes(s), `${s} kept in:\n${m}`);
  assert.equal(bug.mask(m, { env, home: '/home/kim' }), m, 'masking twice changes nothing');
});

test('bug draft: key lines start fields, more lines go on, everything after error: is the error', () => {
  const f = bug.parseDraft('title: a\narea: guard\nexpected: one\ntwo\ncommand:\nnode x\nerror:\ntitle: not a field\nlast\n');
  assert.deepEqual(f, { title: 'a', area: 'guard', expected: 'one\ntwo', command: 'node x', error: 'title: not a field\nlast' });
});

test('bug: writes the report from the draft (facts, masked, fenced), deletes the draft; the same failure again adds a line; --list', () => {
  const repo = makeRepo({ commit: true });
  let r = repo.kit(['bug']);
  assert.equal(r.rc, 2, r.out);
  assert.match(r.stderr, /no draft at \.trash\/tmp\/kit-bug\.md/);
  repo.write('notes.md', draft());
  r = repo.kit(['bug', 'notes.md']);
  assert.equal(r.rc, 2, r.out);
  assert.match(r.stderr, /the draft must be a file in \.trash\//);
  assert.equal(repo.kit(['bug', '.trash/../notes.md']).rc, 2);
  assert.equal(repo.exists('notes.md'), true, 'a file outside .trash/ is never used up');
  repo.write(bug.DRAFT, draft({ error: `line one\nGITHUB=${GH}\n\`\`\`fenced\`\`\`` }));
  r = repo.kit(['bug']);
  assert.equal(r.rc, 0, r.out);
  assert.match(r.stdout, /^bug: wrote \.claude\/state\/kit-reports\/\d{4}-\d\d-\d\d-guard-guard-blocks-git-status\.md$/m);
  assert.equal(repo.exists(bug.DRAFT), false, 'the draft is used up');
  const [name] = reports(repo);
  const text = repo.read(`${bug.DIR}/${name}`);
  assert.match(text, /^# Kit failure: guard blocks git status\n\n- id: [0-9a-f]{10}\n- area: guard\n- first seen: \S+Z\n- last seen: \S+Z\n- times: 1\n- kit: v\d+\.\d+ · kit files as shipped\n- machine: \S+ .* · Node v\d+.* · git \d.* · (local|cloud session)\n- repo: \S+ · main @ [0-9a-f]{7,}\n- written by: agent\n/);
  assert.match(text, /## What the kit says should happen\ngit status runs \(GUIDE section 4\)\n[\s\S]*## Command\n```\ngit status\n```\n[\s\S]*## Error\n````\nline one\nGITHUB=\[masked\]\n```fenced```\n````\n[\s\S]*## Fix tried\nnone\n$/);
  assert.ok(!text.includes(GH));
  assert.equal(repo.read(`${bug.DIR}/.gitignore`), '*\n', 'ignored by git even without the kit block');
  assert.equal(repo.git('status', '--porcelain', '--ignored=no').stdout.includes('kit-reports'), false);
  repo.write(bug.DRAFT, draft({ tried: 'ran it again: still blocked', error: 'line one\nother tail 123' }));
  r = repo.kit(['bug']);
  assert.match(r.stdout, /seen before: added to .* \(2 times now\)/, r.out);
  assert.equal(reports(repo).length, 1, 'no second file');
  const again = repo.read(`${bug.DIR}/${name}`);
  assert.match(again, /- times: 2\n/);
  assert.match(again, /## Seen again\n- \S+Z · v\d+\.\d+ · [^·\n]+ · tried: ran it again: still blocked\n$/);
  repo.write(bug.DRAFT, draft({ title: 'push gate refused with I authorize', area: 'push-gate', error: 'Push gate: no unlock' }));
  assert.equal(repo.kit(['bug']).rc, 0);
  const list = repo.kit(['bug', '--list']);
  assert.match(list.stdout, /guard {5}x2 guard blocks git status/);
  assert.match(list.stdout, /push-gate x1 push gate refused with I authorize/);
  repo.write(bug.DRAFT, 'title: x\n');
  r = repo.kit(['bug']);
  assert.equal(r.rc, 2);
  assert.match(r.stderr, /needs expected, actual/);
  assert.equal(repo.exists(bug.DRAFT), true, 'a refused draft stays for a fix');
  repo.write(bug.DRAFT, draft({ area: 'nope' }));
  assert.match(repo.kit(['bug']).stderr, /area "nope" is not one of install, update/);
  const status = run(process.execPath, [repo.path('.claude/hooks/statusline.mjs')], { cwd: repo.dir, input: '{}', env: cleanEnv({ CLAUDE_PROJECT_DIR: repo.dir }) });
  assert.match(status.stdout, / · kit reports 2$/m);
  assert.match(repo.kit(['report']).stdout, /## Kit failures: 2 \(for the kit repo: node <KIT>\/tools\/kit\.mjs reports\)\n- (guard|push-gate): /);
  const cloud = makeRepo();
  cloud.write(bug.DRAFT, draft());
  assert.match(cloud.kit(['bug'], { env: cleanEnv({ CLAUDE_CODE_REMOTE: 'true' }) }).stdout, /cloud session: the report is lost/);
  cloud.cleanup();
  repo.cleanup();
});

test('bug --clear is Kim\'s: refused under Claude, moves the reports to .trash/kit-reports/ for him', () => {
  const repo = makeRepo();
  repo.write(bug.DRAFT, draft());
  repo.kit(['bug']);
  const r = underFakeClaude(repo.dir, ['bug', '--clear']);
  assert.equal(r.rc, 1, r.out);
  assert.match(r.stderr, /is Kim's/);
  assert.equal(reports(repo).length, 1);
  const kim = asKim(repo.dir, ['bug', '--clear']);
  if (kim) {
    assert.equal(kim.rc, 0, kim.out);
    assert.match(kim.stdout, /1 report\(s\) moved to \.trash\/kit-reports\//);
    assert.equal(reports(repo).length, 0);
  }
  repo.cleanup();
});

test('bug by the kit itself: a CLI crash, a guard crash, a failing smoke, an install crash', () => {
  const repo = makeRepo({ commit: true });
  repo.write('.claude/kit/cmd/health.mjs', 'export async function main() { throw new Error("boom in health"); }\n');
  let r = repo.kit(['health', 'http://x']);
  assert.equal(r.rc, 2);
  assert.match(r.stderr, /kit: wrote a failure report: \.claude\/state\/kit-reports\/.*-kit-cli-kit-health-crashed\.md/);
  let text = repo.read(`${bug.DIR}/${reports(repo).find(f => f.includes('kit-cli'))}`);
  assert.match(text, /- kit: v\d+\.\d+ · 1 kit file\(s\) differ from the manifest: \.claude\/kit\/cmd\/health\.mjs\n/);
  assert.match(text, /- written by: kit \(automatic\)\n[\s\S]*node \.claude\/kit\/kit\.mjs health http:\/\/x[\s\S]*Error: boom in health/);

  const danger = repo.read('.claude/kit/danger.mjs').replace('export const gatedTool = name => {', 'export const gatedTool = name => { throw new TypeError("guard boom");');
  repo.write('.claude/kit/danger.mjs', danger);
  r = run(process.execPath, [repo.path('.claude/hooks/guard.mjs')], { cwd: repo.dir, env: cleanEnv({ CLAUDE_PROJECT_DIR: repo.dir }),
    input: JSON.stringify({ session_id: 's', cwd: repo.dir, tool_name: 'mcp__db__execute_sql', tool_input: { query: 'select 1' } }) });
  assert.notEqual(r.rc, 0, 'a crashed guard never allows');
  text = repo.read(`${bug.DIR}/${reports(repo).find(f => f.includes('-guard-'))}`);
  assert.match(text, /- area: guard\n[\s\S]*it threw on a mcp__db__execute_sql call[\s\S]*TypeError: guard boom/);

  repo.write('.claude/hooks/statusline.mjs', 'process.exit(3);\n');
  r = repo.kit(['smoke']);
  assert.equal(r.rc, 1, r.out);
  text = repo.read(`${bug.DIR}/${reports(repo).find(f => f.includes('-hooks-'))}`);
  assert.match(text, /# Kit failure: smoke: 1 hook check\(s\) failed\n[\s\S]*## What happened\nstatus line prints\n[\s\S]*statusline\.mjs: exit 3/);
  repo.cleanup();

  const app = makeRepo({ install: false });
  mkdirSync(app.path('.gitignore'));
  r = app.install();
  assert.equal(r.rc, 2, r.out);
  text = app.read(`${bug.DIR}/${reports(app).find(f => f.includes('-install-'))}`);
  assert.match(text, /# Kit failure: kit install crashed\n[\s\S]*EISDIR/);
  app.cleanup();
});

test('tools/kit.mjs reports: every repo under a folder, --days, --full --out (masked again), a missing folder', () => {
  const top = tempDir('reports-');
  const a = makeRepo(), b = makeRepo();
  for (const [repo, title] of [[a, 'guard blocks git status'], [b, 'smoke fails on a Mac']]) { repo.write(bug.DRAFT, draft({ title })); repo.kit(['bug']); }
  const tool = args => run(process.execPath, [join(KIT_REPO, 'tools/kit.mjs'), 'reports', ...args], { cwd: top });
  let r = tool([a.dir, b.dir]);
  assert.equal(r.rc, 0, r.out);
  assert.match(r.stdout, /^reports: 2 kit failure report\(s\) in 2 repo\(s\)\n/);
  assert.match(r.stdout, /guard {5}x1 guard blocks git status \[v\d+\.\d+\][\s\S]*smoke fails on a Mac/);
  assert.match(tool([a.dir, '--days', '1']).stdout, /in 1 repo\(s\) from the last 1 day\(s\)/);
  const out = join(top, 'all.md');
  r = tool([a.dir, b.dir, '--full', '--out', out]);
  assert.match(r.stdout, /reports: wrote .*all\.md/);
  const all = readFileSync(out, 'utf8');
  assert.match(all, /^# Kit failure reports \(\S+Z\)\n[\s\S]*<!-- repo: .* -->\n# Kit failure: guard blocks git status[\s\S]*# Kit failure: smoke fails on a Mac/);
  const nest = tempDir('nest-');
  assert.match(tool([nest]).stdout, /0 kit failure report\(s\) in 0 repo\(s\)/);
  r = tool([join(top, 'missing')]);
  assert.equal(r.rc, 2);
  assert.match(r.stderr, /no folder/);
  assert.equal(tool(['--days', 'x']).rc, 2);
  a.cleanup(); b.cleanup();
});
