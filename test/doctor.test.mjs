// doctor: PASS on a fresh install, and the exact FIX line for each broken setup.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, chmodSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeRepo, tempDir, cleanEnv, KIT_REPO, KIM } from './helpers.mjs';

// A fake `claude` first on PATH (the real one is never run by the tests), printing this version.
function fakeClaude(version) {
  const bin = tempDir('fake-claude-bin-');
  writeFileSync(join(bin, 'claude'), `#!/bin/sh\necho "${version} (Claude Code)"\n`);
  chmodSync(join(bin, 'claude'), 0o755);
  return { env: cleanEnv({ PATH: `${bin}:${process.env.PATH}` }), done: () => rmSync(bin, { recursive: true, force: true }) };
}
function setup(files = {}) {
  const repo = makeRepo({ files: { 'package.json': '{"name":"app","scripts":{"test":"node --test","lint":"eslint ."}}\n', ...files } });
  repo.git('config', 'user.name', KIM.name);
  repo.git('config', 'user.email', KIM.email);
  return repo;
}
// --platform linux by default, so the Mac sandbox lines show only in the test that asks for them (CI runs on macOS too).
const doctor = (repo, claude = '2.1.400', args = ['--platform', 'linux']) => {
  const fc = fakeClaude(claude);
  const r = repo.kit(['doctor', ...args], { env: fc.env });
  fc.done();
  return r;
};

test('doctor: a fresh install passes, with INFO lines for Kim\'s own GitHub settings', () => {
  const repo = setup();
  const r = doctor(repo);
  assert.equal(r.rc, 0, r.out);
  assert.doesNotMatch(r.stdout, /^FIX/m);
  for (const what of ['Node', 'Claude Code 2.1.400', 'kit files match the manifest', '.claude/kit.json valid', `git user.email = ${KIM.email}`,
    'git hooks in .githooks/ call the kit CLI', 'settings run the kit hooks', 'one gate: the guard sees the live connector tools', 'worktrees start from HEAD', 'checks: lint, test',
    'REVIEW.md present', '.gitignore has the kit block', 'hooks run here']) assert.match(r.stdout, new RegExp(`^PASS .*${what.replace(/[.*+?()[\]\\]/g, '\\$&')}`, 'm'), what);
  assert.match(r.stdout, /^INFO GitHub .*ruleset/m);
  assert.doesNotMatch(r.stdout, /^INFO Supabase/m);
  assert.match(r.stdout, /doctor: \d+ pass · 0 fix/);
  repo.cleanup();
});

test('doctor via tools/kit.mjs compares with the KIT version and says how to fix either way', () => {
  const repo = setup();
  const fc = fakeClaude('2.1.400');
  let r = repo.tool('doctor', ['--platform', 'linux'], { env: fc.env });
  assert.equal(r.rc, 0, r.out);
  assert.match(r.stdout, /^PASS kit v.*, same as /m);
  // a broken kit file in the repo cannot break the KIT's doctor
  repo.write('.claude/kit/stacks.mjs', 'syntax error here(\n');
  r = repo.tool('doctor', ['--platform', 'linux'], { env: fc.env });
  assert.equal(r.rc, 1);
  assert.match(r.stdout, /^FIX  1 kit file\(s\) missing or changed: \.claude\/kit\/stacks\.mjs -> node .*\/tools\/kit\.mjs update \.$/m);
  repo.write('.claude/kit.json', '{"version": "99.0"}\n');
  r = repo.tool('doctor', ['--platform', 'linux'], { env: fc.env });
  assert.equal(r.rc, 1);
  assert.ok(r.stdout.includes("-> paste v99.0's install line (INSTALL.md)"), r.stdout);
  fc.done();
  repo.cleanup();
});

test('doctor: broken setups give the exact FIX command', () => {
  const repo = setup({ 'supabase/config.toml': '' });
  repo.write('.claude/skills/fix/SKILL.md', 'changed\n');
  repo.write('.claude/kit.json', JSON.stringify({ version: JSON.parse(repo.read('.claude/kit.json')).version, usageGuard: { normalAt5h: 80 }, swarm: 'yes', checks: { tset: 'x' } }));
  repo.git('config', 'user.email', 'someone@else.dev');
  repo.git('config', '--unset', 'core.hooksPath');
  writeFileSync(repo.path('.githooks/pre-push'), 'node scripts/push-gate.mjs\n');
  const s = JSON.parse(repo.read('.claude/settings.json'));
  delete s.permissions.ask; delete s.worktree; s.hooks.PreToolUse = []; s.permissions.defaultMode = 'acceptEdits';
  repo.write('.claude/settings.json', JSON.stringify(s));
  repo.write('.gitignore', 'node_modules/\n');
  rmSync(repo.path('REVIEW.md'));
  repo.write('scripts/push-gate.mjs', '// v6 leftover\n');
  const r = doctor(repo, '2.1.100');
  assert.equal(r.rc, 1);
  const fixLine = (re, cmd) => {
    const line = r.stdout.split('\n').find(l => l.startsWith('FIX') && re.test(l));
    assert.ok(line, `no FIX line for ${re}\n${r.stdout}`);
    assert.ok(line.endsWith(`-> ${cmd}`), line);
  };
  const UPDATE = '/project-setup update'; // what Kim types (the in-repo doctor does not know where the kit lives)
  fixLine(/Claude Code 2\.1\.100 is older/, 'claude update');
  fixLine(/1 kit file\(s\) missing or changed: \.claude\/skills\/fix\/SKILL\.md/, UPDATE);
  fixLine(/old v6 kit files left: scripts\/push-gate\.mjs/, UPDATE);
  fixLine(/kit\.json has v6 keys \(usageGuard\)/, UPDATE);
  fixLine(/swarm: "yes" is string, expected boolean/, 'set "swarm" in .claude/kit.json to a valid value, or delete it for the default (protected: Kim says "I authorize")');
  fixLine(/checks\.tset: unknown key/, 'delete "checks.tset" from .claude/kit.json (protected: Kim says "I authorize")');
  fixLine(/git user\.email is "someone@else\.dev"/, `git config user.email "${KIM.email}"`);
  fixLine(/git hooks off/, 'git config core.hooksPath .githooks');
  fixLine(/git hooks: pre-push lacks push-gate, check/, UPDATE);
  fixLine(/settings lack the kit hooks: PreToolUse guard\.mjs/, UPDATE);
  fixLine(/the guard hook lacks the live connector tools/, UPDATE);
  fixLine(/worktree\.baseRef is not "head"/, UPDATE);
  fixLine(/REVIEW\.md missing/, UPDATE);
  fixLine(/defaultMode acceptEdits/, UPDATE);
  fixLine(/\.gitignore lacks \.env/, UPDATE);
  assert.match(r.stdout, /^INFO Supabase \(Kim\): MFA/m);
  // the fixes the tool can make are made by update: run it, then doctor passes again (identity is Kim's own step)
  repo.git('config', 'user.email', KIM.email);
  repo.write('.claude/kit.json', JSON.stringify({ version: '6.9', usageGuard: { normalAt5h: 80 } }));
  assert.equal(repo.tool('update').rc, 0);
  const after = doctor(repo);
  assert.equal(after.rc, 0, after.out);
  repo.cleanup();
});

test('doctor: no identity, no hooks at all, a repo with no checks, and the Mac sandbox', () => {
  const repo = makeRepo({ identity: false });
  rmSync(repo.path('.githooks'), { recursive: true });
  const r = doctor(repo, '2.1.400', ['--platform', 'darwin']);
  assert.equal(r.rc, 1);
  assert.match(r.stdout, /^FIX  \.claude\/identity\.json missing .* -> \/project-setup \(it asks once\)$/m);
  assert.match(r.stdout, /^FIX  git hooks not installed .* -> \/project-setup update$/m);
  assert.match(r.stdout, /^FIX  no format, lint, typecheck or test step.* -> add "checks": \{"test": "<your test command>"\} to \.claude\/kit\.json/m);
  assert.match(r.stdout, /^FIX  Mac sandbox: .* -> \/project-setup update$/m);
  assert.doesNotMatch(r.stdout, /~\//, 'no ~ path in a FIX command');
  repo.cleanup();
});

test('doctor: claude not on PATH and cloud sessions only skip the version check', () => {
  const repo = setup();
  const r = repo.kit(['doctor', '--platform', 'linux'], { env: cleanEnv({ PATH: '/nonexistent', CLAUDE_CODE_REMOTE: 'true' }) });
  assert.match(r.stdout, /^INFO Claude Code version: not checked in a cloud session$/m);
  const r2 = repo.kit(['doctor', '--platform', 'linux'], { env: cleanEnv({ PATH: '/usr/bin:/bin' }) });
  assert.match(r2.stdout, /^INFO Claude Code version: `claude` not found on PATH, not checked$/m);
  repo.cleanup();
});

test('doctor: CLAUDE.md or a note naming a script that is gone (old v6 commands) is a FIX; a script that exists is fine', () => {
  const repo = setup({ 'scripts/seed.mjs': '// mine\n' });
  repo.write('CLAUDE.md', '# App\nall checks: node scripts/check.mjs · seed: node scripts/seed.mjs\n');
  repo.write('.claude/memory/notes.md', 'ratchet (report only): node scripts/quality-ratchet.mjs --check\n');
  const r = doctor(repo);
  assert.equal(r.rc, 1);
  assert.match(r.stdout, /^FIX  stale commands: CLAUDE\.md names scripts\/check\.mjs; \.claude\/memory\/notes\.md names scripts\/quality-ratchet\.mjs \(gone\) -> /m);
  assert.doesNotMatch(r.stdout, /seed\.mjs/);
  repo.write('CLAUDE.md', '# App\nall checks: node .claude/kit/kit.mjs check\n');
  repo.write('.claude/memory/notes.md', 'x\n');
  assert.doesNotMatch(doctor(repo).stdout, /stale commands/);
  repo.cleanup();
});

test('doctor: CI with actions pinned by tag, no history secret scan or no data check (Supabase) is a FIX; the kit template passes', () => {
  const repo = setup({ 'supabase/config.toml': '' });
  repo.write('.github/workflows/ci.yml', 'jobs:\n  t:\n    steps:\n      - uses: actions/checkout@v4\n      - uses: ./.github/actions/mine\n      - run: npm test\n');
  const r = doctor(repo);
  assert.match(r.stdout, /^FIX  CI: actions not pinned by commit \(ci\.yml: actions\/checkout@v4\); no history secret scan; no data check -> .*merge\/ci\.yml/m);
  repo.write('.github/workflows/ci.yml', readFileSync(join(KIT_REPO, 'merge/ci.yml'), 'utf8'));
  assert.match(doctor(repo).stdout, /^PASS CI: actions pinned by commit, history secret scan, data check/m);
  repo.cleanup();
});
