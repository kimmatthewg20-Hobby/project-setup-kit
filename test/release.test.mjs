// tools/release.mjs through tools/kit.mjs: verify (is the kit folder exactly the commit Kim named?), prompt and latest.
// Each test copies the kit into a throwaway git repo that plays the kit folder, so nothing here touches the real one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { KIT_REPO, tempDir, run, cleanEnv } from './helpers.mjs';
import { isKimsRepo } from '../tools/release.mjs';

const VERSION = readFileSync(join(KIT_REPO, 'VERSION'), 'utf8').trim();
const TAG = `v${VERSION}`;
const ORIGIN = 'https://github.com/kimmatthewg20-Hobby/project-setup-kit.git';

function fakeKit({ origin = ORIGIN, tag = TAG } = {}) {
  const dir = tempDir('kit-clone-');
  for (const d of ['tools', 'kit', 'merge', 'templates', 'VERSION']) cpSync(join(KIT_REPO, d), join(dir, d), { recursive: true });
  const git = (...a) => spawnSync('git', a, { cwd: dir, encoding: 'utf8', env: cleanEnv() });
  git('init', '-q', '-b', 'main');
  git('-c', 'user.name=Kim', '-c', 'user.email=k@example.com', '-c', 'core.hooksPath=/dev/null', 'add', '-A');
  git('-c', 'user.name=Kim', '-c', 'user.email=k@example.com', '-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'kit');
  if (origin) git('remote', 'add', 'origin', origin);
  if (tag) git('tag', tag);
  const kit = (...args) => run(process.execPath, [join(dir, 'tools/kit.mjs'), ...args], { cwd: dir });
  return { dir, git, kit, head: () => git('rev-parse', 'HEAD').stdout.trim(),
    commit: msg => git('-c', 'user.name=Kim', '-c', 'user.email=k@example.com', '-c', 'commit.gpgsign=false', 'commit', '-qam', msg) };
}

test('verify: the exact commit, clean, from Kim\'s repo, on its tag, every file as the manifest says = VERIFIED', () => {
  const k = fakeKit();
  const r = k.kit('verify', k.head(), '--tag', TAG, '--no-gh');
  assert.equal(r.rc, 0, r.out);
  assert.match(r.stdout, /^PASS kit folder is at commit [0-9a-f]{40}$/m);
  assert.match(r.stdout, /^PASS tag v[\d.]+ names this commit$/m);
  assert.match(r.stdout, /^PASS all \d+ kit files match the manifest$/m);
  assert.match(r.stdout, /^verify: VERIFIED kit v/m);
  assert.doesNotMatch(r.stdout, /^(STOP|WARN)/m);
  // the same commit with no --tag still verifies; the tag check is skipped
  assert.equal(k.kit('verify', k.head(), '--no-gh').rc, 0);
});

test('verify: another commit, local changes, a changed or extra kit file, or another origin = STOP', () => {
  const k = fakeKit();
  const sha = k.head();
  let r = k.kit('verify', 'a'.repeat(40), '--no-gh');
  assert.equal(r.rc, 1);
  assert.match(r.stdout, /^STOP the kit folder is at [0-9a-f]{40}, not the commit you named/m);
  assert.match(r.stdout, /^verify: STOP \(1\)/m);

  appendFileSync(join(k.dir, 'kit/.claude/hooks/guard.mjs'), '\n// changed\n');
  r = k.kit('verify', sha, '--no-gh');
  assert.equal(r.rc, 1);
  assert.match(r.stdout, /^STOP the kit folder has local changes: .*guard\.mjs/m);
  assert.match(r.stdout, /^STOP kit files differ from the manifest: \.claude\/hooks\/guard\.mjs/m);

  k.commit('changed guard'); // committed: the folder is clean, but the commit is no longer Kim's and the file no longer matches
  r = k.kit('verify', k.head(), '--no-gh');
  assert.equal(r.rc, 1);
  assert.match(r.stdout, /^STOP kit files differ from the manifest/m);

  const e = fakeKit();
  writeFileSync(join(e.dir, 'kit/.claude/hooks/extra.mjs'), 'export {};\n');
  e.git('add', '-A'); e.commit('extra');
  r = e.kit('verify', e.head(), '--no-gh');
  assert.equal(r.rc, 1);
  assert.match(r.stdout, /\.claude\/hooks\/extra\.mjs \(not listed\)/);

  const o = fakeKit({ origin: 'https://github.com/someone-else/project-setup-kit.git' });
  r = o.kit('verify', o.head(), '--no-gh');
  assert.equal(r.rc, 1);
  assert.match(r.stdout, /^STOP origin is https:\/\/github\.com\/someone-else\//m);
});

test('verify: a tag that names another commit, or does not match VERSION = STOP; bad arguments = usage', () => {
  const k = fakeKit({ tag: null });
  const first = k.head();
  writeFileSync(join(k.dir, 'README.md'), 'later\n'); k.git('add', '-A'); k.commit('later');
  k.git('tag', TAG, first); // the tag stays on the older commit
  let r = k.kit('verify', k.head(), '--tag', TAG, '--no-gh');
  assert.equal(r.rc, 1);
  assert.match(r.stdout, new RegExp(`^STOP tag ${TAG.replace(/\./g, '\\.')} names ${first} here`, 'm'));
  r = k.kit('verify', k.head(), '--tag', 'v0.1', '--no-gh');
  assert.equal(r.rc, 1);
  assert.match(r.stdout, /^STOP tag v0\.1 but the kit's VERSION says v/m);
  assert.equal(k.kit('verify', k.head().slice(0, 12)).rc, 2, 'a short commit is refused');
  assert.equal(k.kit('verify').rc, 2);
  assert.equal(k.kit('verify', k.head(), '--tag', 'main').rc, 2);
});

test('verify: with no local tag, the tag on the remote is read (and must name the commit)', () => {
  const bare = tempDir('kit-bare-');
  spawnSync('git', ['init', '-q', '--bare', bare]);
  const k = fakeKit({ origin: bare, tag: null });
  // send the copy's commit to the remote under the tag's name, so only the remote has the tag
  spawnSync('git', ['-C', k.dir, 'send-pack', '--force', bare, `${k.head()}:refs/tags/${TAG}`], { env: cleanEnv() });
  let r = k.kit('verify', k.head(), '--tag', TAG, '--no-gh');
  assert.match(r.stdout, new RegExp(`^PASS tag ${TAG.replace(/\./g, '\\.')} on GitHub names this commit`, 'm'), r.out);
  assert.match(r.stdout, /^STOP origin is .*kit-bare-/m); // a local folder is not Kim's repo
  spawnSync('git', ['-C', bare, 'tag', '-d', TAG]);
  r = k.kit('verify', k.head(), '--tag', TAG, '--no-gh');
  assert.match(r.stdout, new RegExp(`^STOP GitHub has no tag ${TAG.replace(/\./g, '\\.')}`, 'm'), r.out);
});

test('isKimsRepo: https, ssh and scp forms of Kim\'s repo only', () => {
  for (const u of [ORIGIN, 'https://github.com/kimmatthewg20-Hobby/project-setup-kit', 'git@github.com:kimmatthewg20-Hobby/project-setup-kit.git',
    'ssh://git@github.com/kimmatthewg20-Hobby/project-setup-kit.git', 'https://github.com/KimMatthewG20-hobby/Project-Setup-Kit/'])
    assert.equal(isKimsRepo(u), true, u);
  for (const u of ['https://github.com/kimmatthewg20-Hobby/project-setup-kit.evil.git', 'https://evil.com/kimmatthewg20-Hobby/project-setup-kit.git',
    'https://github.com/kimmatthewg20-Hobby/project-setup-kit-fork', 'https://github.com.evil.com/kimmatthewg20-Hobby/project-setup-kit', '', null])
    assert.equal(isKimsRepo(u), false, String(u));
});

test('prompt: prints the paste line for a clean checkout on its tag, and refuses anything else', () => {
  const k = fakeKit();
  let r = k.kit('prompt');
  assert.equal(r.rc, 0, r.out);
  assert.equal(r.stdout.trim(), `Install my project-setup kit in this repo. Follow INSTALL.md from github.com/kimmatthewg20-Hobby/project-setup-kit `
    + `at tag ${TAG}, commit ${k.head()}. Stop if anything does not match.`);
  writeFileSync(join(k.dir, 'notes.txt'), 'x\n');
  r = k.kit('prompt');
  assert.equal(r.rc, 1);
  assert.match(r.stderr, /it has local changes/);
  const u = fakeKit({ tag: null });
  r = u.kit('prompt');
  assert.equal(r.rc, 1);
  assert.match(r.stderr, new RegExp(`there is no tag ${TAG.replace(/\./g, '\\.')} here`));
});

test('latest: names a newer release tag and moves nothing; offline is not an error', () => {
  const remote = fakeKit({ origin: null, tag: null });
  remote.git('tag', 'v1.0'); remote.git('tag', 'v99.2'); remote.git('tag', 'v99.10'); remote.git('tag', 'not-a-release');
  const k = fakeKit({ origin: remote.dir });
  const before = k.head();
  let r = k.kit('latest');
  assert.equal(r.rc, 0, r.out);
  assert.match(r.stdout, /^NEWER kit v[\d.]+ here; v99\.10 is released\. Nothing moved/m);
  assert.equal(k.head(), before);
  remote.git('tag', '-d', 'v99.2'); remote.git('tag', '-d', 'v99.10');
  assert.match(k.kit('latest').stdout, /is the newest release/);
  const off = fakeKit({ origin: join(tempDir('none-'), 'missing') });
  r = off.kit('latest');
  assert.equal(r.rc, 0);
  assert.match(r.stdout, /kit release check failed \(offline\?\), using v/);
});
