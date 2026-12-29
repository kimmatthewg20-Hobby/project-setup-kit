// Test helpers: throwaway git repos with the kit installed, and a way to run kit commands in them.
// Every command runs with Claude's (and other agents') variables removed, so a test sees what Kim's own terminal would see. When the test
// itself runs under Claude Code (a claude parent process), asKim() starts the command detached from it (Linux setsid).
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, symlinkSync, chmodSync, cpSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const KIT_REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
export const KIM = { name: 'Kim Test', email: '1+kim@users.noreply.github.com' };
const lib = await import(join(KIT_REPO, 'kit/.claude/kit/lib.mjs'));
export const underClaude = lib.isClaude({});

export function cleanEnv(extra = {}) {
  const env = { ...process.env };
  const agent = /^(AGENT|CURSOR_AGENT|CURSOR_EXTENSION_HOST_ROLE|GEMINI_CLI|CODEX_\w+|AUGMENT_AGENT|CLINE_ACTIVE|OPENCODE_CLIENT|ANTIGRAVITY_AGENT)$/;
  for (const k of Object.keys(env)) if (k === 'CLAUDECODE' || k.startsWith('CLAUDE_CODE_') || k === 'KIT_UNLOCK_DIR' || k.startsWith('GIT_') || agent.test(k)) delete env[k];
  return { ...env, ...extra };
}

export function tempDir(prefix = 'kit-test-') { return mkdtempSync(join(tmpdir(), prefix)); }

// A git repo as Kim, with files written and (by default) the kit installed and Kim's identity set up.
export function makeRepo({ files = {}, install = true, identity = true, commit = false } = {}) {
  const dir = tempDir();
  const repo = {
    dir,
    path: rel => join(dir, rel),
    write(rel, text) { mkdirSync(dirname(join(dir, rel)), { recursive: true }); writeFileSync(join(dir, rel), text); return repo; },
    read: rel => readFileSync(join(dir, rel), 'utf8'),
    exists: rel => existsSync(join(dir, rel)),
    git: (...args) => spawnSync('git', args, { cwd: dir, encoding: 'utf8', env: cleanEnv() }),
    kit: (args, opts) => kit(dir, args, opts),
    install: (args = []) => run(process.execPath, [join(KIT_REPO, 'tools/kit.mjs'), 'install', '.', '--no-sandbox', ...args], { cwd: dir }),
    tool: (cmd, args = [], opts = {}) => run(process.execPath, [join(KIT_REPO, 'tools/kit.mjs'), cmd, '.', ...args], { cwd: dir, ...opts }),
    commit(msg = 'base') { repo.git('add', '-A'); return repo.git('-c', 'core.hooksPath=/dev/null', 'commit', '-qm', msg); },
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
  repo.git('init', '-q', '-b', 'main');
  repo.git('config', 'user.name', KIM.name);
  repo.git('config', 'user.email', KIM.email);
  repo.git('config', 'commit.gpgsign', 'false');
  for (const [rel, text] of Object.entries(files)) repo.write(rel, text);
  if (install) {
    const r = repo.install();
    if (r.rc !== 0) throw new Error(`install failed: ${r.stdout}${r.stderr}`);
  }
  if (identity) repo.write('.claude/identity.json', JSON.stringify(KIM));
  if (commit) repo.commit(typeof commit === 'string' ? commit : 'base');
  return repo;
}

export function run(cmd, args, { cwd, env = cleanEnv(), input = '', timeout = 120000 } = {}) {
  const r = spawnSync(cmd, args, { cwd, env, input, encoding: 'utf8', timeout });
  return { rc: r.status, stdout: String(r.stdout || ''), stderr: String(r.stderr || ''), out: `${r.stdout || ''}${r.stderr || ''}` };
}

export const kit = (dir, args, { env = cleanEnv(), input = '' } = {}) => run(process.execPath, ['.claude/kit/kit.mjs', ...args], { cwd: dir, env, input });

// Run a kit command with a parent process named "claude" (as Claude Code's own is), variables removed.
export function underFakeClaude(dir, args, { input = '', env = {} } = {}) {
  const bin = tempDir('fake-claude-');
  symlinkSync('/bin/sh', join(bin, 'claude'));
  writeFileSync(join(bin, 'in.txt'), input);
  const line = `"${process.execPath}" .claude/kit/kit.mjs ${args.map(a => `'${a}'`).join(' ')} < "${join(bin, 'in.txt')}"; exit $?`;
  const r = run(join(bin, 'claude'), ['-c', line], { cwd: dir, env: cleanEnv(env) });
  rmSync(bin, { recursive: true, force: true });
  return r;
}

// Run a kit command as Kim's own terminal would: no Claude variables and no Claude parent process.
// Returns null when that cannot be arranged here (under Claude Code on a machine without setsid): the test skips.
export function asKim(dir, args, { input = '', env = {} } = {}) {
  if (!underClaude) return kit(dir, args, { input, env: cleanEnv(env) });
  if (process.platform !== 'linux' || spawnSync('setsid', ['--version']).error) return null;
  const box = tempDir('as-kim-');
  writeFileSync(join(box, 'in.txt'), input);
  const line = `cd "${dir}" && "${process.execPath}" .claude/kit/kit.mjs ${args.map(a => `'${a}'`).join(' ')} < "${join(box, 'in.txt')}" > "${join(box, 'out')}" 2> "${join(box, 'err')}"; echo $? > "${join(box, 'rc.tmp')}"; mv "${join(box, 'rc.tmp')}" "${join(box, 'rc')}"`;
  spawnSync('setsid', ['-f', 'sh', '-c', line], { env: cleanEnv(env), stdio: 'ignore' });
  const until = Date.now() + 60000;
  while (!existsSync(join(box, 'rc')) && Date.now() < until) spawnSync('sleep', ['0.1']);
  const read = f => { try { return readFileSync(join(box, f), 'utf8'); } catch { return ''; } };
  const res = { rc: Number(read('rc').trim()), stdout: read('out'), stderr: read('err') };
  res.out = res.stdout + res.stderr;
  rmSync(box, { recursive: true, force: true });
  return res;
}

// A bin folder whose curl always fails (no network in tests): put it first on PATH.
export function offlinePath() {
  const bin = tempDir('offline-bin-');
  writeFileSync(join(bin, 'curl'), '#!/bin/sh\necho "curl: (6) blocked in tests" >&2\nexit 6\n');
  chmodSync(join(bin, 'curl'), 0o755);
  return { PATH: `${bin}:${process.env.PATH}`, bin };
}

// A throwaway copy of the kit as a git repo that plays the kit folder (KIT): one commit, an origin, a plain tag.
export const KIT_ORIGIN = 'https://github.com/kimmatthewg20-Hobby/project-setup-kit.git';
export function fakeKit({ origin = KIT_ORIGIN, tag = `v${readFileSync(join(KIT_REPO, 'VERSION'), 'utf8').trim()}` } = {}) {
  const dir = tempDir('kit-clone-');
  for (const d of ['tools', 'kit', 'merge', 'templates', 'VERSION', 'INSTALL.md']) cpSync(join(KIT_REPO, d), join(dir, d), { recursive: true });
  const git = (...a) => spawnSync('git', a, { cwd: dir, encoding: 'utf8', env: cleanEnv() });
  git('init', '-q', '-b', 'main');
  git('-c', 'user.name=Kim', '-c', 'user.email=k@example.com', '-c', 'core.hooksPath=/dev/null', 'add', '-A');
  git('-c', 'user.name=Kim', '-c', 'user.email=k@example.com', '-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'kit');
  if (origin) git('remote', 'add', 'origin', origin);
  if (tag) git('-c', 'tag.gpgSign=false', 'tag', tag);
  const kit = (...args) => run(process.execPath, [join(dir, 'tools/kit.mjs'), ...args], { cwd: dir });
  return { dir, git, kit, head: () => git('rev-parse', 'HEAD').stdout.trim(),
    commit: msg => git('-c', 'user.name=Kim', '-c', 'user.email=k@example.com', '-c', 'commit.gpgsign=false', 'commit', '-qam', msg) };
}

