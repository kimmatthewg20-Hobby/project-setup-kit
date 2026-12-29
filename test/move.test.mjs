// tools/move.mjs: `kit.mjs move` (KIT to a release in one command Claude Code's sandbox can let through) and
// `kit.mjs sandbox` (Kim's one-time settings entry). A bare repo stands in for GitHub through an insteadOf rewrite, so the
// kit folder's configured origin is Kim's real URL and nothing touches the network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { tempDir, cleanEnv, fakeKit, run } from './helpers.mjs';
import { world, newKey, noKeygen, OLD, NEW, NEXT } from './kit-world.mjs';

test('move --commit: Kim\'s install line moves KIT to that commit; a stale local tag of that name changes nothing', () => {
  const w = world();
  w.git('-c', 'tag.gpgSign=false', 'tag', NEW, w.A); // left behind before Kim tagged the release again
  const r = w.cli('move', '--tag', NEW, '--commit', w.B);
  assert.equal(r.rc, 0, r.out);
  assert.match(r.stdout, new RegExp(`^PASS tag ${NEW.replace(/\./g, '\\.')} on GitHub names ${w.B}$`, 'm'));
  assert.match(r.stdout, /^verify: VERIFIED/m, 'the release ran its own verify');
  assert.match(r.stdout, new RegExp(`^move: VERIFIED kit v${NEXT.replace(/\./g, '\\.')} \\(${NEW.replace(/\./g, '\\.')}\\) at ${w.B}`, 'm'));
  assert.equal(w.head(), w.B);
  assert.equal(w.git('status', '--porcelain').stdout, '');
});

test('move --commit: a tag naming another commit, local changes or a strange origin = STOP, KIT stays', () => {
  let w = world();
  let r = w.cli('move', '--tag', NEW, '--commit', w.A);
  assert.equal(r.rc, 1, r.out);
  assert.match(r.stdout, /^STOP tag .* on GitHub names .*, not /m);
  assert.equal(w.head(), w.A);
  w = world();
  writeFileSync(join(w.kit, 'note.txt'), 'x');
  r = w.cli('move', '--tag', NEW, '--commit', w.B);
  assert.equal(r.rc, 1);
  assert.match(r.stdout, /has local changes/);
  assert.equal(w.head(), w.A);
  w = world();
  w.git('remote', 'set-url', 'origin', 'https://github.com/someone/project-setup-kit.git');
  r = w.cli('move', '--tag', NEW, '--commit', w.B);
  assert.equal(r.rc, 1);
  assert.match(r.stdout, /origin is https:\/\/github\.com\/someone/);
});

test('move: a release that does not verify leaves KIT where it was (on its branch too)', () => {
  const w = world({ extra: gh => writeFileSync(join(gh.dir, 'kit/.claude/kit/GUIDE.md'), 'changed after the manifest\n') });
  w.git('checkout', '-q', '-b', 'mine', w.A);
  const r = w.cli('move', '--tag', NEW, '--commit', w.B);
  assert.equal(r.rc, 1, r.out);
  assert.match(r.stdout, /^STOP that release did not verify, so the kit folder is back at /m);
  assert.equal(w.head(), w.A);
  assert.equal(w.git('symbolic-ref', '--short', 'HEAD').stdout.trim(), 'mine');
});

test('move: usage errors exit 2 and touch nothing', () => {
  const w = world();
  for (const args of [[], ['--signed', '--commit', w.B, '--tag', NEW], ['--commit', w.B], ['--tag', NEW, '--commit', 'abc'],
    ['--signed', '--tag', 'v1.0$(touch pwned)'], ['--tag', 'main', '--commit', w.B]]) {
    const r = w.cli('move', ...args);
    assert.equal(r.rc, 2, `${args.join(' ')}: ${r.out}`);
  }
  assert.equal(w.head(), w.A);
  assert.ok(!existsSync(join(w.kit, 'pwned')));
});

test('move --signed: the newest tag signed with the key in Kim\'s block; the key comes from his file, not the command', { skip: noKeygen }, () => {
  const keys = tempDir('kit-keys-'), kim = newKey(keys, 'kim'), thief = newKey(keys, 'thief');
  let w = world({ signNew: kim });
  let r = w.cli('move', '--signed');
  assert.equal(r.rc, 1, 'no block yet');
  assert.match(r.stdout, /no hands-free kit block with a key in .*CLAUDE\.md or .*AGENTS\.md/);
  w.block(kim.line);
  r = w.cli('move', '--signed');
  assert.equal(r.rc, 0, r.out);
  assert.match(r.stdout, /^PASS tag .* is signed by Kim's key \(SHA256:/m);
  assert.equal(w.head(), w.B);

  // the key only in ~/.codex/AGENTS.md (Codex) works the same
  w = world({ signNew: kim });
  mkdirSync(join(w.home, '.codex'), { recursive: true });
  writeFileSync(join(w.home, '.codex', 'AGENTS.md'), `   ${kim.line}\n`);
  assert.equal(w.cli('move', '--signed', '--tag', NEW).rc, 0);

  // signed by another key, or not signed: STOP, KIT stays
  w = world({ signNew: thief });
  w.block(kim.line);
  r = w.cli('move', '--signed');
  assert.equal(r.rc, 1, r.out);
  assert.match(r.stdout, /not signed by the key in Kim's hands-free kit block: .*No principal matched/);
  assert.equal(w.head(), w.A);
  w = world();
  w.block(kim.line);
  r = w.cli('move', '--signed', '--tag', NEW);
  assert.equal(r.rc, 1);
  assert.match(r.stdout, /not signed by the key/);
  assert.equal(w.head(), w.A);
});

test('move --signed: a crafted tag name is never fetched, and an older release is refused', { skip: noKeygen }, () => {
  const keys = tempDir('kit-keys-'), kim = newKey(keys, 'kim');
  const w = world({ signNew: kim, signOld: true });
  w.block(kim.line);
  const bare = join(w.home, 'github.git');
  spawnSync('git', ['-C', bare, 'tag', 'v99.0$(touch${IFS}pwned)', w.A], { env: cleanEnv() });
  let r = w.cli('move', '--signed');
  assert.equal(r.rc, 0, r.out);
  assert.equal(w.head(), w.B, 'the crafted name was skipped');
  assert.ok(!existsSync(join(w.kit, 'pwned')));
  r = w.cli('move', '--signed', '--tag', OLD);
  assert.equal(r.rc, 1, r.out);
  assert.match(r.stdout, /older than the kit here/);
  assert.equal(w.head(), w.B);
});

test('sandbox: Kim\'s settings get one entry for this kit folder, kept with his own; never for a kit outside ~/.claude', () => {
  const w = world();
  const file = join(w.home, '.claude', 'settings.json');
  writeFileSync(file, JSON.stringify({ model: 'opus', sandbox: { excludedCommands: ['docker compose *'], enabled: true } }, null, 2));
  let r = w.cli('sandbox');
  assert.equal(r.rc, 1, r.out);
  assert.match(r.stdout, /needs "node .*\/\.claude\/skills\/project-setup\/tools\/kit\.mjs \*"/);
  assert.match(r.stdout, /! node .*tools\/kit\.mjs sandbox --write/);
  r = w.cli('sandbox', '--write');
  assert.equal(r.rc, 0, r.out);
  const s = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(s.model, 'opus');
  assert.equal(s.sandbox.enabled, true);
  assert.equal(s.sandbox.excludedCommands[0], 'docker compose *');
  assert.ok(s.sandbox.excludedCommands.includes(`node ${w.kit}/tools/kit.mjs *`), 'the path the agent types (and the real one, under a symlink)');
  assert.ok(s.sandbox.excludedCommands.every(e => e === 'docker compose *' || /^node \/\S+\/\.claude\/skills\/project-setup\/tools\/kit\.mjs \*$/.test(e)));
  r = w.cli('sandbox', '--write');
  assert.equal(r.rc, 0);
  assert.match(r.stdout, /already lets/);
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).sandbox.excludedCommands.length, s.sandbox.excludedCommands.length, 'nothing added twice');

  writeFileSync(file, '{ not json');
  assert.equal(w.cli('sandbox', '--write').rc, 2);
  assert.equal(readFileSync(file, 'utf8'), '{ not json', 'a file it cannot read is left alone');
  writeFileSync(file, JSON.stringify({ sandbox: { excludedCommands: 'x' } }));
  assert.equal(w.cli('sandbox', '--write').rc, 2);

  // a kit folder anywhere else: a sandboxed command could write there, so its commands never leave the sandbox
  const k = fakeKit();
  const out = run(process.execPath, [join(k.dir, 'tools/kit.mjs'), 'sandbox', '--write'], { cwd: k.dir, env: w.env });
  assert.equal(out.rc, 2);
  assert.match(out.stderr, /is not inside .*\.claude/);
});
