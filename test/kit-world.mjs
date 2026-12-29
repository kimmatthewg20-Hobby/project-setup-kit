// The kit folder in a home folder, and Kim's GitHub as a bare repo reached through an insteadOf rewrite (no network).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { KIT_REPO, tempDir, cleanEnv, fakeKit, run, KIT_ORIGIN } from './helpers.mjs';
import { signerLine } from '../tools/signed.mjs';

export const V = readFileSync(join(KIT_REPO, 'VERSION'), 'utf8').trim();
export const NEXT = V.replace(/(\d+)$/, n => String(Number(n) + 1));
export const OLD = `v${V}`, NEW = `v${NEXT}`;
export const noKeygen = spawnSync('ssh-keygen', ['-?']).error ? 'ssh-keygen is not installed here' : false;

export function newKey(dir, name) {
  spawnSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', name, '-f', join(dir, name)]);
  return { priv: join(dir, name), line: signerLine(readFileSync(join(dir, `${name}.pub`), 'utf8')).line };
}

// Kim's GitHub (a bare repo) with OLD at A and NEW at B, and KIT in a home folder, cloned from Kim's URL and at A.
export function world({ signNew = null, signOld = false, extra = null } = {}) {
  const gh = fakeKit({ origin: null, tag: null });
  const A = gh.head();
  const sign = t => gh.git('-c', 'gpg.format=ssh', '-c', 'gpg.ssh.program=ssh-keygen', '-c', `user.signingkey=${signNew.priv}`,
    '-c', 'user.name=Kim', '-c', 'user.email=k@example.com', 'tag', '-s', t, '-m', t);
  if (signOld) sign(OLD); else gh.git('-c', 'tag.gpgSign=false', '-c', 'user.name=Kim', '-c', 'user.email=k@example.com', 'tag', '-a', OLD, '-m', OLD);
  writeFileSync(join(gh.dir, 'VERSION'), `${NEXT}\n`);
  spawnSync(process.execPath, [join(gh.dir, 'tools/gen-manifest.mjs')], { cwd: gh.dir, env: cleanEnv() });
  if (extra) extra(gh);
  gh.commit(`kit ${NEXT}`);
  const B = gh.head();
  if (signNew) sign(NEW);
  else gh.git('-c', 'tag.gpgSign=false', '-c', 'user.name=Kim', '-c', 'user.email=k@example.com', 'tag', '-a', NEW, '-m', NEW);
  const home = tempDir('kit-home-'), bare = join(home, 'github.git'), cfg = join(home, '.gitconfig');
  spawnSync('git', ['clone', '-q', '--bare', gh.dir, bare], { env: cleanEnv() });
  writeFileSync(cfg, `[user]\n\tname = Kim\n\temail = k@example.com\n[commit]\n\tgpgsign = false\n[tag]\n\tgpgSign = false\n[url "${bare}"]\n\tinsteadOf = ${KIT_ORIGIN}\n`);
  const env = cleanEnv({ HOME: home, GIT_CONFIG_GLOBAL: cfg, CLAUDE_CONFIG_DIR: join(home, '.claude'), CODEX_HOME: join(home, '.codex') });
  const kit = join(home, '.claude', 'skills', 'project-setup');
  spawnSync('git', ['clone', '-q', KIT_ORIGIN, kit], { env });
  const git = (...a) => spawnSync('git', a, { cwd: kit, env, encoding: 'utf8' });
  git('checkout', '-q', '--detach', A);
  return { gh, A, B, home, env, kit, git, head: () => git('rev-parse', 'HEAD').stdout.trim(),
    cli: (...args) => run(process.execPath, [join(kit, 'tools/kit.mjs'), ...args], { cwd: kit, env }),
    block: line => { mkdirSync(join(home, '.claude'), { recursive: true }); writeFileSync(join(home, '.claude', 'CLAUDE.md'), `# Kim\n\n   ${line}\n`); } };
}

