// Pinned releases of the kit folder (KIT). The trust anchor is the commit in Kim's own message, never a page an agent reads.
// Run from KIT, through tools/kit.mjs:
//   node <KIT>/tools/kit.mjs verify <commit> [--tag vX.Y] [--no-gh]   is KIT exactly that commit of Kim's kit repo, untouched?
//       PASS / WARN / STOP lines; exit 0 = VERIFIED, 1 = STOP (install nothing), 2 = usage. --no-gh skips GitHub's release record.
//       --signers FILE: the tag must also carry Kim's SSH signature (tools/signed.mjs). With no commit, only that is checked,
//       so the kit already installed can check a new release before it is checked out: exit 0 = SIGNED.
//   node <KIT>/tools/kit.mjs prompt    the line Kim pastes to any agent to install this release (KIT on its tag, clean)
//   node <KIT>/tools/kit.mjs latest    is a newer release tag on GitHub? Changes nothing (Step 0 of /project-setup).
// INSTALL.md says how an agent uses them. verify runs code from the folder it checks, so INSTALL.md first compares
// `git rev-parse HEAD` with the commit itself: git names a commit by a hash of all its content.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname, resolve, relative, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const REPO = 'kimmatthewg20-Hobby/project-setup-kit';
const KIT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { cmpVersion } = await import(pathToFileURL(join(KIT, 'kit/.claude/kit/lib.mjs')).href);
const { signedBy, signer } = await import(pathToFileURL(join(KIT, 'tools/signed.mjs')).href);
const MANIFEST = '.claude/kit/manifest.json';

const sh = (cmd, args, timeout = 30000) => {
  const r = spawnSync(cmd, args, { cwd: KIT, encoding: 'utf8', timeout });
  return { ok: r.status === 0, out: String(r.stdout || '').trim(), err: String(r.stderr || r.error || '').trim() };
};
const git = (...args) => sh('git', args);
const version = () => readFileSync(join(KIT, 'VERSION'), 'utf8').trim();
// https, ssh and scp forms of Kim's repo on github.com, with or without .git.
export const isKimsRepo = url => new RegExp(`^(https://github\\.com/|git@github\\.com:|ssh://git@github\\.com/)${REPO}(\\.git)?/?$`, 'i')
  .test(String(url || '').trim());
// The commit a tag names here (annotated tags peeled), or ''.
const tagCommit = tag => { const r = git('rev-parse', '-q', '--verify', `refs/tags/${tag}^{commit}`); return r.ok ? r.out : ''; };
// The commit a tag names on GitHub: { sha } ('' when the tag is not there), or { offline: reason }.
function remoteTag(tag) {
  const r = git('ls-remote', '--tags', 'origin', `refs/tags/${tag}`, `refs/tags/${tag}^{}`);
  if (!r.ok) return { offline: (r.err.split('\n')[0] || 'git ls-remote failed') };
  const rows = r.out.split('\n').filter(Boolean).map(l => l.split(/\s+/));
  const peeled = rows.find(([, ref]) => ref.endsWith('^{}')), plain = rows.find(([, ref]) => !ref.endsWith('^{}'));
  return { sha: (peeled || plain || [''])[0] };
}
const walk = dir => readdirSync(dir).flatMap(n => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : [p]; });

export function verify(argv) {
  const opt = name => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] || '' : null; };
  const tag = opt('--tag'), signers = opt('--signers');
  const sha = argv.find((a, i) => !a.startsWith('--') && !['--tag', '--signers'].includes(argv[i - 1])) || '';
  if ((sha ? !/^[0-9a-f]{40}$/.test(sha) : !(tag && signers)) || (tag !== null && !/^v\d+(\.\d+)*$/.test(tag)) || signers === '' || (signers && !tag)) {
    console.error('usage: node <KIT>/tools/kit.mjs verify <the full 40-character commit> [--tag vX.Y [--signers FILE]] [--no-gh]\n'
      + '       node <KIT>/tools/kit.mjs verify --tag vX.Y --signers FILE   (only the signature, before checking the release out)');
    return 2;
  }
  const lines = [];
  const pass = m => lines.push(`PASS ${m}`), warn = m => lines.push(`WARN ${m}`), stop = m => lines.push(`STOP ${m}`);
  const sig = () => {
    const s = signedBy(KIT, tag, signers);
    s.ok ? pass(`tag ${tag} is signed by Kim's key (${s.key})`) : stop(`tag ${tag} is not signed by the key in Kim's instructions: ${s.why}`);
  };
  if (!sha) { // signature only: the kit already installed checks a new release before anyone checks it out
    sig();
    const c = tagCommit(tag), ok = !lines.some(l => l.startsWith('STOP'));
    console.log(lines.join('\n'));
    console.log(ok ? `verify: SIGNED ${tag} at ${c}` : 'verify: STOP. Install nothing; tell Kim what did not match.');
    return ok ? 0 : 1;
  }

  const head = git('rev-parse', 'HEAD');
  if (!head.ok) stop(`${KIT} is not a git checkout of the kit (${head.err.split('\n')[0]})`);
  else if (head.out !== sha) stop(`the kit folder is at ${head.out}, not the commit you named (${sha})`);
  else pass(`kit folder is at commit ${sha}`);

  const st = git('status', '--porcelain', '--untracked-files=all');
  if (!st.ok || st.out) stop(`the kit folder has local changes: ${st.out.split('\n').slice(0, 3).join(', ') || st.err}`);
  else pass('no local changes in the kit folder');

  const origin = git('config', '--get', 'remote.origin.url').out; // as configured; an insteadOf rewrite is the machine owner's
  isKimsRepo(origin) ? pass(`origin is github.com/${REPO}`) : stop(`origin is ${origin || 'missing'}, not github.com/${REPO}`);

  const v = version();
  if (tag) {
    if (tag !== `v${v}`) stop(`tag ${tag} but the kit's VERSION says v${v}`);
    const here = tagCommit(tag), there = here ? null : remoteTag(tag);
    if (here) here === sha ? pass(`tag ${tag} names this commit`) : stop(`tag ${tag} names ${here} here, not ${sha}`);
    else if (there.offline) warn(`could not read tag ${tag} on GitHub (${there.offline}); the commit check above still holds`);
    else if (!there.sha) stop(`GitHub has no tag ${tag}`);
    else there.sha === sha ? pass(`tag ${tag} on GitHub names this commit`) : stop(`tag ${tag} on GitHub names ${there.sha}, not ${sha}`);
  }
  if (signers) sig();

  let manifest = null;
  try { manifest = JSON.parse(readFileSync(join(KIT, 'kit', MANIFEST), 'utf8')); } catch {}
  if (!manifest || !manifest.files) stop(`kit/${MANIFEST} is missing or unreadable`);
  else {
    const src = join(KIT, 'kit'), listed = new Set(Object.keys(manifest.files));
    const bad = Object.entries(manifest.files).filter(([rel, h]) => !existsSync(join(src, rel))
      || createHash('sha256').update(readFileSync(join(src, rel))).digest('hex') !== h).map(([rel]) => rel);
    const extra = walk(src).map(p => relative(src, p).split(sep).join('/')).filter(rel => rel !== MANIFEST && !listed.has(rel));
    if (manifest.version !== v) stop(`the manifest says v${manifest.version}, VERSION says v${v}`);
    if (bad.length || extra.length) stop(`kit files differ from the manifest: ${[...bad, ...extra.map(r => `${r} (not listed)`)].slice(0, 4).join(', ')}`);
    else pass(`all ${listed.size} kit files match the manifest`);
  }

  if (tag && !argv.includes('--no-gh')) {
    const gh = sh('gh', ['release', 'verify', tag, '-R', REPO], 60000);
    if (gh.ok) pass(`GitHub's release record for ${tag} checks out (gh release verify)`);
    else warn(`gh release verify ${tag}: ${(gh.err || gh.out).split('\n')[0] || 'not available'} (optional; the commit check is what counts)`);
  }

  const stops = lines.filter(l => l.startsWith('STOP')).length;
  console.log(lines.join('\n'));
  console.log(stops ? `verify: STOP (${stops}). Install nothing; tell Kim what did not match.`
    : `verify: VERIFIED kit v${v}${tag ? ` (${tag})` : ''} at ${sha.slice(0, 12)}`);
  return stops ? 1 : 0;
}

export function prompt() {
  const v = version(), tag = `v${v}`, head = git('rev-parse', 'HEAD').out, dirty = git('status', '--porcelain', '--untracked-files=all').out;
  if (!head || tagCommit(tag) !== head || dirty) {
    console.error(`prompt: the kit folder must be clean and checked out at tag ${tag} (git -C ${KIT} checkout ${tag}); `
      + `${dirty ? 'it has local changes' : tagCommit(tag) ? `HEAD is ${head.slice(0, 12)}` : `there is no tag ${tag} here`}.`);
    return 1;
  }
  console.log(`Install my project-setup kit in this repo. Follow INSTALL.md from github.com/${REPO} at tag ${tag}, `
    + `commit ${head}. Stop if anything does not match.`);
  return 0;
}

export function latest() {
  const v = version();
  const r = sh('git', ['ls-remote', '--tags', '--refs', 'origin'], 20000);
  if (!r.ok) { console.log(`kit release check failed (offline?), using v${v}`); return 0; }
  const tags = r.out.split('\n').map(l => (l.match(/\trefs\/tags\/v(\d+(?:\.\d+)*)$/) || [])[1]).filter(Boolean);
  const newest = tags.sort((a, b) => cmpVersion(b, a))[0];
  if (newest && cmpVersion(newest, v) > 0)
    console.log(`NEWER kit v${v} here; v${newest} is released. Nothing moved: Kim's install line, or his hands-free kit block (INSTALL.md), moves it.`);
  else console.log(`kit v${v} is the newest release${newest ? '' : ' (no release tags found)'}`);
  return 0;
}

export function main(cmd, argv) {
  if (cmd === 'verify') return verify(argv);
  if (cmd === 'signer') return signer(argv);
  if (cmd === 'prompt') return prompt();
  return latest();
}
