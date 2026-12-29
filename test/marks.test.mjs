// Build marks (kit.mjs marks): LICENSE per owner, robots.txt AI rules, stamped build IDs and canary words, verify, sign, find, key.
// Every test points KIT_MARKS_HOME at a temp folder, so nothing touches ~/.config/kit-marks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFileSync, readFileSync, existsSync, statSync, mkdirSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { makeRepo, cleanEnv, tempDir, KIT_REPO } from './helpers.mjs';

const { buildId, canaries, ID_RE } = await import(join(KIT_REPO, 'kit/.claude/kit/cmd/marks.mjs'));
const KEY = 'a'.repeat(64);
const WEB = { 'package.json': '{"name":"app","dependencies":{"vite":"5.0.0"},"scripts":{"test":"node -e 0"}}\n' };
const noKeygen = spawnSync('ssh-keygen', ['-?']).error ? 'ssh-keygen is not installed here' : false;

function setup({ marks = { owner: 'self', holder: 'Kim Test' }, files = WEB } = {}) {
  const repo = makeRepo({ files });
  const cfg = JSON.parse(repo.read('.claude/kit.json'));
  if (marks) cfg.marks = marks;
  repo.write('.claude/kit.json', JSON.stringify(cfg));
  repo.commit();
  const home = tempDir('kit-marks-');
  repo.marks = (args, extra = {}) => repo.kit(['marks', ...args], { env: cleanEnv({ KIT_MARKS_HOME: home, GITHUB_SHA: '', VERCEL_GIT_COMMIT_SHA: '', ...extra }) });
  repo.home = home;
  repo.head = repo.git('rev-parse', 'HEAD').stdout.trim();
  repo.dist = () => {
    repo.write('dist/index.html', '<!doctype html><html><head><title>t</title></head><body></body></html>\n');
    repo.write('dist/assets/app.js', 'console.log(1);\n').write('dist/assets/app.css', 'a{color:red}\n').write('dist/app.js.map', '{}');
  };
  return repo;
}

test('marks init (own app, web): LICENSE, TERMS.md and robots.txt training rules; a second run keeps them', () => {
  const repo = setup();
  const r = repo.marks(['init']);
  assert.equal(r.rc, 0, r.out);
  assert.match(repo.read('LICENSE'), /^Copyright \(c\) \d{4} Kim Test\. All rights reserved\./);
  assert.match(repo.read('LICENSE'), /train, fine-tune or evaluate an artificial intelligence/);
  assert.match(repo.read('TERMS.md'), /written permission of Kim Test/);
  const robots = repo.read('public/robots.txt');
  assert.match(robots, /User-agent: GPTBot\nDisallow: \//);
  assert.match(robots, /User-agent: ClaudeBot\nDisallow: \//);
  assert.doesNotMatch(robots, /PerplexityBot|Claude-SearchBot/);
  assert.match(robots, /Content-Signal: search=yes, ai-train=no\n/);
  assert.match(r.stdout, /a reading, not legal advice/);
  assert.match(r.stdout, /--group ai-crawlers --action deny/);
  assert.doesNotMatch(r.stdout, /ai-assistants/);
  repo.write('LICENSE', 'mine\n');
  const again = repo.marks(['init']);
  assert.equal(again.rc, 0);
  assert.equal(repo.read('LICENSE'), 'mine\n');
  assert.match(again.stdout, /LICENSE exists: kept as is/);
  repo.cleanup();
});

test('marks init (employer, no web app): the LICENSE names the employer and claims no copyright; no TERMS.md or robots.txt', () => {
  const repo = setup({ marks: { owner: 'employer', holder: 'DOLE Regional Office V' }, files: { 'package.json': '{"name":"tool","scripts":{"test":"node -e 0"}}\n' } });
  assert.equal(repo.marks(['init']).rc, 0);
  const lic = repo.read('LICENSE');
  assert.match(lic, /^Made by Kim Test for DOLE Regional Office V\./);
  assert.doesNotMatch(lic, /Copyright|All rights reserved/);
  assert.ok(!repo.exists('TERMS.md') && !repo.exists('public/robots.txt'));
  repo.cleanup();
});

test('marks init: ai "all" also asks AI search bots out; "off" writes no robots.txt; an existing robots file gets the rules printed', () => {
  const all = setup({ marks: { owner: 'self', holder: 'Kim Test', ai: 'all' } });
  const r = all.marks(['init']);
  assert.match(all.read('public/robots.txt'), /User-agent: PerplexityBot[\s\S]*ai-train=no, ai-input=no/);
  assert.match(r.stdout, /--group ai-assistants --action deny/);
  all.cleanup();
  const off = setup({ marks: { owner: 'self', holder: 'Kim Test', ai: 'off' } });
  off.marks(['init']);
  assert.ok(!off.exists('public/robots.txt'));
  off.cleanup();
  const own = setup({ files: { ...WEB, 'app/robots.ts': 'export default () => ({})\n' } });
  const o = own.marks(['init']);
  assert.ok(!own.exists('public/robots.txt'));
  assert.match(o.stdout, /app\/robots\.ts exists: add these rules to it:\n# AI rules/);
  own.cleanup();
});

test('marks init without an owner in kit.json refuses and says how; a bad owner is a kit.json error', () => {
  const repo = setup({ marks: null });
  const r = repo.marks(['init']);
  assert.equal(r.rc, 1);
  assert.match(r.stdout, /set "marks": \{"owner"/);
  repo.write('.claude/kit.json', JSON.stringify({ ...JSON.parse(repo.read('.claude/kit.json')), marks: { owner: 'boss', holder: 'X Y' } }));
  assert.match(repo.marks(['init']).stderr, /marks\.owner: "boss" is not one of self, employer/);
  repo.cleanup();
});

test('marks stamp without a key: the build ID in HTML, JS and CSS, a warning, exit 0; maps are left alone', () => {
  const repo = setup();
  repo.dist();
  const r = repo.marks(['stamp']);
  assert.equal(r.rc, 0, r.out);
  const id = `KT-${repo.head.slice(0, 7)}`;
  assert.match(r.stdout, new RegExp(`3 file\\(s\\) in dist carry ${id}\\n`));
  assert.match(r.stdout, /WARN no marks key/);
  assert.match(repo.read('dist/index.html'), new RegExp(`<head><meta name="build" content="${id}"><title>`));
  assert.match(repo.read('dist/assets/app.js'), new RegExp(`console\\.log\\(1\\);\\n\\n/\\*! build:${id} \\*/\\n$`));
  assert.equal(repo.read('dist/app.js.map'), '{}');
  repo.cleanup();
});

test('marks stamp with the key: a keyed ID and one canary word per file type; a rerun changes nothing; verify finds them', () => {
  const repo = setup();
  repo.dist();
  const env = { KIT_MARKS_KEY: KEY };
  assert.equal(repo.marks(['stamp'], env).rc, 0);
  const id = buildId('KT', repo.head, KEY), [wh, wj, wc] = canaries(KEY, id);
  assert.match(id, /^KT-[0-9a-f]{7}-[0-9a-f]{6}$/);
  assert.ok([wh, wj, wc].every(w => /^[a-z]{10}$/.test(w)) && new Set([wh, wj, wc]).size === 3);
  assert.match(repo.read('dist/index.html'), new RegExp(`content="${id} ${wh}"`));
  assert.match(repo.read('dist/assets/app.js'), new RegExp(`/\\*! build:${id} ${wj} \\*/\\n$`));
  assert.match(repo.read('dist/assets/app.css'), new RegExp(`/\\*! build:${id} ${wc} \\*/\\n$`));
  const before = ['dist/index.html', 'dist/assets/app.js', 'dist/assets/app.css'].map(repo.read);
  const again = repo.marks(['stamp'], env);
  assert.match(again.stdout, /0 file\(s\) in dist/);
  assert.deepEqual(['dist/index.html', 'dist/assets/app.js', 'dist/assets/app.css'].map(repo.read), before);
  const v = repo.marks(['verify', 'dist'], env);
  assert.equal(v.rc, 0, v.out);
  assert.match(v.stdout, new RegExp(`${id}: GENUINE, commit ${repo.head.slice(0, 7)}`));
  assert.match(v.stdout, new RegExp(`canary word ${wj}: build of commit`));
  // A copier keeps only the JS word (IDs stripped): still found.
  repo.write('copy/app.js', `/* ${wj} */\n`);
  assert.equal(repo.marks(['verify', 'copy/app.js'], env).rc, 0);
  repo.cleanup();
});

test('marks verify: a forged or foreign ID is not genuine; no marks at all exits 1', () => {
  const repo = setup();
  const env = { KIT_MARKS_KEY: KEY };
  repo.write('found.js', `/*! build:KT-${repo.head.slice(0, 7)}-000000 */\n`);
  const r = repo.marks(['verify', 'found.js'], env);
  assert.equal(r.rc, 1);
  assert.match(r.stdout, /not made with this key/);
  repo.write('plain.js', 'console.log(2)\n');
  assert.match(repo.marks(['verify', 'plain.js'], env).stdout, /no mark matches/);
  assert.equal(repo.marks(['verify'], env).rc, 2);
  repo.cleanup();
});

test('marks stamp --for: the office is in the ID, verify names it, and the ledger keeps the line', () => {
  const repo = setup();
  repo.dist();
  const env = { KIT_MARKS_KEY: KEY };
  const r = repo.marks(['stamp', 'dist', '--for', 'CNPO Office'], env);
  const id = buildId('KT', repo.head, KEY, 'cnpooffice');
  assert.match(r.stdout, new RegExp(id.replace('.', '\\.')));
  assert.match(repo.marks(['verify', 'dist'], env).stdout, /GENUINE, commit [0-9a-f]{7}, made for cnpooffice/);
  assert.match(readFileSync(join(repo.home, 'ledger.tsv'), 'utf8'), new RegExp(`\\t${id.replace('.', '\\.')}\\t${repo.head}\\tcnpooffice\\t`));
  repo.cleanup();
});

test('marks stamp: a source map line stays last; <header> without <head> is not touched; pinned script hashes keep JS and CSS as they are', () => {
  const repo = setup();
  repo.write('dist/a.js', 'x();\n//# sourceMappingURL=a.js.map\n').write('dist/b.css', 'a{}\n/*# sourceMappingURL=b.css.map */')
    .write('dist/frag.html', '<header>h</header>');
  const env = { KIT_MARKS_KEY: KEY };
  repo.marks(['stamp'], env);
  const id = buildId('KT', repo.head, KEY);
  assert.match(repo.read('dist/a.js'), new RegExp(`^x\\(\\);\\n/\\*! build:${id} [a-z]{10} \\*/\\n//# sourceMappingURL=a\\.js\\.map\\n$`));
  assert.match(repo.read('dist/b.css'), /\*\/\n\/\*# sourceMappingURL=b\.css\.map \*\/$/);
  const once = repo.read('dist/a.js');
  repo.marks(['stamp'], env);
  assert.equal(repo.read('dist/a.js'), once);
  assert.equal(repo.read('dist/frag.html'), '<header>h</header>');
  const sri = setup();
  sri.write('dist/index.html', '<html><head><script src="a.js" integrity="sha384-x"></script></head></html>').write('dist/a.js', 'x();\n');
  const r = sri.marks(['stamp'], env);
  assert.match(r.stdout, /WARN the HTML pins script hashes/);
  assert.equal(sri.read('dist/a.js'), 'x();\n');
  assert.match(sri.read('dist/index.html'), /<meta name="build"/);
  repo.cleanup(); sri.cleanup();
});

test('marks init: an existing LICENSE.md counts as the LICENSE', () => {
  const repo = setup({ files: { ...WEB, 'LICENSE.md': 'MIT\n' } });
  assert.match(repo.marks(['init']).stdout, /LICENSE\.md exists: kept as is/);
  assert.ok(!repo.exists('LICENSE'));
  repo.cleanup();
});

test('marks stamp: no build folder is a note, not a failure; marks.out and arguments pick the folders', () => {
  const repo = setup();
  const r = repo.marks(['stamp']);
  assert.equal(r.rc, 0);
  assert.match(r.stdout, /no build folder/);
  repo.write('site/index.html', '<html><head></head></html>');
  assert.match(repo.marks(['stamp', 'site']).stdout, /1 file\(s\) in site carry/);
  repo.cleanup();
});

test('marks key: made once with owner-only access, never replaced', () => {
  const repo = setup();
  const r = repo.marks(['key']);
  assert.equal(r.rc, 0, r.out);
  const f = join(repo.home, 'key'), k = readFileSync(f, 'utf8');
  assert.match(k, /^[0-9a-f]{64}\n$/);
  if (process.platform !== 'win32') assert.equal(statSync(f).mode & 0o777, 0o600);
  assert.match(r.stdout, /vercel env add KIT_MARKS_KEY production/);
  assert.doesNotMatch(r.out, new RegExp(k.trim()));
  assert.match(repo.marks(['key']).stdout, /already at/);
  assert.equal(readFileSync(f, 'utf8'), k);
  repo.cleanup();
});

test('marks sign: a proof of the source with the build files; unsigned without an SSH key (exit 0)', () => {
  const repo = setup();
  repo.dist();
  repo.git('config', 'user.signingkey', ''); // this machine's global git config may name a key
  const out = tempDir('kit-proof-');
  const r = repo.marks(['sign', '--dir', 'dist', '--out', out]);
  assert.equal(r.rc, 0, r.out);
  const file = r.stdout.match(/proof: (\S+)/)[1];
  const proof = readFileSync(file, 'utf8');
  assert.match(proof, new RegExp(`^kit-marks proof v1\\n[\\s\\S]*commit ${repo.head}\\n[\\s\\S]*source-tar-sha256 [0-9a-f]{64}\\n`));
  assert.match(proof, /[0-9a-f]{64} {2}dist\/index\.html\n/);
  assert.match(r.stdout, /WARN no SSH signing key/);
  assert.ok(!existsSync(`${file}.sig`));
  repo.cleanup();
});

test('marks sign: signed with the SSH key in git config, and ssh-keygen verifies it', { skip: noKeygen }, () => {
  const repo = setup();
  const dir = tempDir('kit-sk-'), sk = join(dir, 'key');
  spawnSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'kim@mac', '-f', sk]);
  repo.git('config', 'gpg.format', 'ssh');
  repo.git('config', 'user.signingkey', sk);
  const out = tempDir('kit-proof-');
  const r = repo.marks(['sign', '--out', out]);
  assert.match(r.stdout, /signed: /, r.out);
  const file = r.stdout.match(/proof: (\S+)/)[1];
  writeFileSync(join(dir, 'allowed'), `kim@mac ${readFileSync(`${sk}.pub`, 'utf8')}`);
  const v = spawnSync('ssh-keygen', ['-Y', 'verify', '-f', join(dir, 'allowed'), '-I', 'kim@mac', '-n', 'kit-marks', '-s', `${file}.sig`], { input: readFileSync(file), encoding: 'utf8' });
  assert.equal(v.status, 0, v.stderr);
  repo.cleanup();
});

test('marks find: lists copies outside the owner\'s account (gh faked); no key exits 2', () => {
  const repo = setup();
  repo.git('remote', 'add', 'origin', 'https://github.com/kimtest/app.git');
  const bin = tempDir('kit-bin-');
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, 'gh'), '#!/bin/sh\necho "thief/clone src/app.js"\necho "kimtest/app dist/app.js"\n');
  chmodSync(join(bin, 'gh'), 0o755);
  const env = { KIT_MARKS_KEY: KEY, PATH: `${bin}:${process.env.PATH}` };
  const r = repo.marks(['find', '--commits', '1'], env);
  assert.equal(r.rc, 1, r.out);
  assert.match(r.stdout, /COPY\? thief\/clone src\/app\.js \(build of [0-9a-f]{7}\)/);
  assert.doesNotMatch(r.stdout, /COPY\? kimtest\//);
  assert.equal(repo.marks(['find'], { PATH: env.PATH }).rc, 2);
  repo.cleanup();
});

test('marks: the ID pattern reads back every ID buildId makes', () => {
  for (const id of [buildId('KT', 'abcdef1234', KEY), buildId('KMSG', 'abcdef1234', KEY, 'office2'), buildId('AB', 'abcdef1234', '')]) {
    const m = [...id.matchAll(ID_RE)];
    assert.equal(m.length, 1);
    assert.equal(m[0][0], id);
  }
});

test('doctor: build marks off is an INFO line; on without a LICENSE is a FIX with the command', () => {
  const off = setup({ marks: null });
  assert.match(off.kit(['doctor', '--platform', 'linux']).stdout, /^INFO build marks off/m);
  off.cleanup();
  const on = setup();
  assert.match(on.kit(['doctor', '--platform', 'linux']).stdout, /^FIX {2}build marks on, no LICENSE -> node \.claude\/kit\/kit\.mjs marks init$/m);
  on.cleanup();
});
