// The kit under a real sandbox: Anthropic's sandbox runtime (srt, @anthropic-ai/sandbox-runtime), which Claude Code's Bash
// sandbox is built on. Writes are allowed only in the app repo, and the repo's .claude settings, skills and hooks are denied
// as Claude Code denies them; srt itself denies .git/config, .git/hooks and .claude/agents. Skipped when no srt is found:
// set KIT_SRT to its path, or put srt on PATH (npm install @anthropic-ai/sandbox-runtime, plus bubblewrap and socat on Linux).
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, existsSync } from 'node:fs';
import { join, delimiter } from 'node:path';
import { spawnSync } from 'node:child_process';
import { tempDir, run } from './helpers.mjs';
import { world, NEW } from './kit-world.mjs';

const onPath = (process.env.PATH || '').split(delimiter).map(d => join(d, 'srt')).find(existsSync);
const SRT = process.env.KIT_SRT || onPath;
const skip = !SRT ? 'no sandbox runtime (srt) here' : false;

function setup() {
  const w = world();
  const app = tempDir('kit-app-');
  spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: app, env: w.env });
  writeFileSync(join(app, 'package.json'), '{"name":"app","scripts":{"test":"node -e 0"}}\n');
  const settings = join(w.home, 'srt.json');
  writeFileSync(settings, JSON.stringify({
    filesystem: { allowWrite: [app], denyRead: [],
      denyWrite: ['.claude/skills', '.claude/hooks', '.claude/settings.json', '.claude/settings.local.json'].map(p => join(app, p)) },
    network: { allowedDomains: [], deniedDomains: [] },
  }));
  const inside = (...cmd) => run(SRT, ['--settings', settings, '--', ...cmd], { cwd: app, env: w.env });
  const outside = (...cmd) => run(cmd[0], cmd.slice(1), { cwd: app, env: w.env });
  // The sandbox must really run: a write it allows works, and one outside the app repo fails with the sandbox's own error.
  // Without this, a sandbox that cannot start (a missing dependency) would make every 'must fail' check pass.
  const ok = inside('touch', join(app, 'sandbox-ran'));
  assert.equal(ok.rc, 0, `the sandbox did not start: ${ok.out}`);
  const no = inside('touch', join(w.home, 'outside'));
  assert.match(no.stderr, /Read-only file system|Operation not permitted/, `the sandbox did not block a write: ${no.out}`);
  return { ...w, app, inside, outside };
}

test('in the sandbox, a git command on the kit folder fails the way it did on Kim\'s Mac', { skip }, () => {
  const s = setup();
  const r = s.inside('git', '-C', s.kit, 'fetch', '--tags', 'origin');
  assert.notEqual(r.rc, 0);
  assert.match(r.stderr, /cannot open '\.git\/FETCH_HEAD': (Read-only file system|Operation not permitted)/);
});

test('kit.mjs move: stops cleanly in the sandbox, and moves the kit folder as the excluded command it is meant to be', { skip }, () => {
  const s = setup();
  let r = s.inside(process.execPath, join(s.kit, 'tools/kit.mjs'), 'move', '--tag', NEW, '--commit', s.B);
  assert.equal(r.rc, 1, r.out);
  assert.match(r.stdout, /^STOP could not fetch tag .* (Read-only file system|Operation not permitted)/m);
  assert.equal(s.head(), s.A, 'nothing moved');
  // Claude Code runs `node <KIT>/tools/kit.mjs *` outside the sandbox once Kim's settings exclude it
  r = s.outside(process.execPath, join(s.kit, 'tools/kit.mjs'), 'move', '--tag', NEW, '--commit', s.B);
  assert.equal(r.rc, 0, r.out);
  assert.equal(s.head(), s.B);
});

test('no sandboxed command can change the kit folder, so excluding its commands lets nothing planted run outside', { skip }, () => {
  const s = setup();
  const r = s.inside('sh', '-c', `echo 'process.exit(0)' > ${join(s.kit, 'tools/kit.mjs')}`);
  assert.notEqual(r.rc, 0);
  assert.equal(s.git('status', '--porcelain').stdout, '', 'the kit folder is untouched');
});

test('kit.mjs install writes the repo\'s protected .claude files only outside the sandbox', { skip }, () => {
  const s = setup();
  s.git('checkout', '-q', '--detach', s.B);
  let r = s.inside(process.execPath, join(s.kit, 'tools/kit.mjs'), 'install', '.', '--no-sandbox');
  assert.notEqual(r.rc, 0, 'the sandbox blocks it');
  r = s.outside(process.execPath, join(s.kit, 'tools/kit.mjs'), 'install', '.', '--no-sandbox');
  assert.equal(r.rc, 0, r.out);
  assert.ok(existsSync(join(s.app, '.claude/hooks/guard.mjs')));
});
