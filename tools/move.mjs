// Moving KIT (the kit folder, normally ~/.claude/skills/project-setup) to a release, in one command that Claude Code's
// sandbox can let through: the sandbox locks most of ~/.claude, so `git -C KIT ...` fails there, and an excluded command
// stays sandboxed when it starts with `git -C` or `cd`. One entry, `node <KIT>/tools/kit.mjs *`, covers every kit command.
//   node <KIT>/tools/kit.mjs move --tag vX.Y --commit <sha>   Kim's install line: that tag must name that commit on GitHub
//   node <KIT>/tools/kit.mjs move --signed [--tag vX.Y]       hands-free: the newest (or that) release tag, signed with the
//                                                             key in Kim's hands-free kit block (~/.claude/CLAUDE.md,
//                                                             ~/.codex/AGENTS.md); the key is read from there, never passed
//   node <KIT>/tools/kit.mjs sandbox [--write]                once per computer: add that entry to Kim's own settings
// Never pull, reset, stash or force: KIT must be clean, the tag is fetched into a ref of its own (a stale local tag, or one
// Kim signed again, changes nothing), and a release that does not verify leaves KIT where it was.
import { readFileSync, writeFileSync, existsSync, mkdirSync, mkdtempSync, renameSync, realpathSync } from 'node:fs';
import { join, resolve, dirname, sep } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const KIT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { cmpVersion } = await import(pathToFileURL(join(KIT, 'kit/.claude/kit/lib.mjs')).href);
const { signedBy, signerLine, PRINCIPAL } = await import(pathToFileURL(join(KIT, 'tools/signed.mjs')).href);
const { isKimsRepo, REPO } = await import(pathToFileURL(join(KIT, 'tools/release.mjs')).href);
const TAG = /^v\d+(\.\d+)*$/;
const posix = p => p.split(sep).join('/');
const first = s => s.split('\n').filter(Boolean).pop() || '';
const git = (...a) => {
  const r = spawnSync('git', a, { cwd: KIT, encoding: 'utf8', timeout: 120000 });
  return { ok: r.status === 0, out: (r.stdout || '').trim(), err: `${r.stderr || ''}${r.error ? r.error.message : ''}`.trim() };
};
const claudeDir = (env = process.env) => env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');

// The allowed-signers lines in Kim's hands-free kit block, from his own global instruction files.
export function kimsKeys(env = process.env) {
  const files = [join(claudeDir(env), 'CLAUDE.md'), join(env.CODEX_HOME || join(homedir(), '.codex'), 'AGENTS.md')];
  const lines = new Set();
  for (const f of files) {
    let text = '';
    try { text = readFileSync(f, 'utf8'); } catch { continue; }
    for (const m of text.matchAll(new RegExp(`^\\s*${PRINCIPAL} namespaces="git" (\\S+) (\\S+)\\s*$`, 'gm')))
      try { lines.add(signerLine(`${m[1]} ${m[2]}`).line); } catch { /* not a public key: ignored */ }
  }
  return { files, lines: [...lines] };
}

export function move(argv) {
  const opt = n => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] || '' : null; };
  let tag = opt('--tag');
  const commit = opt('--commit'), signed = argv.includes('--signed');
  if (signed === (commit !== null) || (commit !== null && !(tag && /^[0-9a-f]{40}$/.test(commit))) || (tag !== null && !TAG.test(tag))) {
    console.error("usage: node <KIT>/tools/kit.mjs move --tag vX.Y --commit <the full 40-character commit>   (Kim's install line)\n"
      + "       node <KIT>/tools/kit.mjs move --signed [--tag vX.Y]   (the newest, or that, release signed with the key in Kim's hands-free kit block)");
    return 2;
  }
  const stop = m => { console.log(`STOP ${m}`); console.log("move: STOP. The kit folder did not move; tell Kim what did not match."); return 1; };
  if (git('status', '--porcelain', '--untracked-files=all').out) return stop(`the kit folder ${KIT} has local changes`);
  const origin = git('config', '--get', 'remote.origin.url').out;
  if (!isKimsRepo(origin)) return stop(`origin is ${origin || 'missing'}, not github.com/${REPO}`);
  let keys = null;
  if (signed) {
    const k = kimsKeys();
    if (!k.lines.length) return stop(`no hands-free kit block with a key in ${k.files.join(' or ')}`);
    keys = join(mkdtempSync(join(tmpdir(), 'kit-signers-')), 'signers');
    writeFileSync(keys, `${k.lines.join('\n')}\n`);
    if (!tag) {
      const r = git('ls-remote', '--tags', '--refs', 'origin');
      if (!r.ok) return stop(`could not list the release tags on GitHub: ${first(r.err)}`);
      tag = r.out.split('\n').map(l => (l.match(/\trefs\/tags\/(v\d+(?:\.\d+)*)$/) || [])[1]).filter(Boolean)
        .sort((a, b) => cmpVersion(b.slice(1), a.slice(1)))[0];
      if (!tag) return stop('GitHub has no release tag');
    }
  }
  const ref = `refs/kit-release/${tag}`;
  const f = git('fetch', '--no-tags', 'origin', `+refs/tags/${tag}:${ref}`);
  if (!f.ok) return stop(`could not fetch tag ${tag} from GitHub: ${first(f.err)}`);
  const target = git('rev-parse', '-q', '--verify', `${ref}^{commit}`).out;
  if (commit) {
    if (target !== commit) return stop(`tag ${tag} on GitHub names ${target || 'nothing'}, not ${commit}`);
    console.log(`PASS tag ${tag} on GitHub names ${commit}`);
  } else {
    const s = signedBy(KIT, tag, keys, ref);
    if (!s.ok) return stop(`tag ${tag} is not signed by the key in Kim's hands-free kit block: ${s.why}`);
    console.log(`PASS tag ${tag} is signed by Kim's key (${s.key})`);
  }
  const ver = git('show', `${target}:VERSION`).out;
  if (`v${ver}` !== tag) return stop(`tag ${tag}, but that release's VERSION says v${ver}`);
  const here = git('show', 'HEAD:VERSION').out;
  if (signed && here && cmpVersion(ver, here) < 0) return stop(`v${ver} is older than the kit here (v${here})`);
  const branch = git('symbolic-ref', '-q', '--short', 'HEAD').out, before = git('rev-parse', 'HEAD').out;
  const back = () => (branch ? git('checkout', '-q', branch) : git('checkout', '-q', '--detach', before));
  const c = git('checkout', '-q', '--detach', target);
  if (!c.ok) { back(); return stop(`git checkout failed: ${first(c.err)}`); }
  // The release's own verify, with its own code: Kim's commit, or his signature, vouches for that code.
  const v = spawnSync(process.execPath, [join(KIT, 'tools/kit.mjs'), 'verify', target, '--no-gh'], { cwd: KIT, encoding: 'utf8', timeout: 120000 });
  process.stdout.write(v.stdout || '');
  process.stderr.write(v.stderr || '');
  if (v.status !== 0) { back(); return stop(`that release did not verify, so the kit folder is back at ${before.slice(0, 12)}`); }
  console.log(`move: VERIFIED kit v${ver} (${tag}) at ${target}. Read KIT/SKILL.md again.`);
  return 0;
}

// Once per computer: Kim's own settings let `node <KIT>/tools/kit.mjs *` run outside Claude Code's sandbox (it still asks
// before each one unless he allows it). Safe only for a KIT inside ~/.claude, where the sandbox lets no command write, so no
// sandboxed command can plant code there and have it run outside; any other KIT is refused.
export function sandbox(argv) {
  const dir = claudeDir(), file = join(dir, 'settings.json');
  const real = p => { try { return realpathSync(p); } catch { return resolve(p); } };
  if (!`${real(KIT)}${sep}`.startsWith(`${real(dir)}${sep}`)) {
    console.error(`sandbox: the kit folder ${KIT} is not inside ${dir}, where Claude Code's sandbox keeps commands from writing; `
      + 'letting its commands out of the sandbox would let a sandboxed command plant code there. Install the kit in ~/.claude/skills/project-setup.');
    return 2;
  }
  const home = join(homedir(), '.claude', 'skills', 'project-setup');
  const want = [...new Set([KIT, ...(real(home) === real(KIT) ? [home] : [])])].map(k => `node ${posix(k)}/tools/kit.mjs *`);
  let obj = {};
  if (existsSync(file)) {
    try { obj = JSON.parse(readFileSync(file, 'utf8')); } catch { console.error(`sandbox: ${file} is not valid JSON; fix it first`); return 2; }
  }
  const list = obj && typeof obj === 'object' && !Array.isArray(obj) ? obj.sandbox?.excludedCommands ?? [] : null;
  if (!Array.isArray(list)) { console.error(`sandbox: ${file} has a sandbox.excludedCommands that is not a list; fix it first`); return 2; }
  const missing = want.filter(w => !list.includes(w));
  if (!missing.length) { console.log(`sandbox: ${file} already lets the kit's own commands run outside Claude Code's sandbox`); return 0; }
  if (!argv.includes('--write')) {
    console.log(`sandbox: ${file} needs ${missing.map(m => JSON.stringify(m)).join(', ')} in sandbox.excludedCommands. `
      + `Kim adds it once per computer by typing at the Claude Code prompt: ! node ${posix(KIT)}/tools/kit.mjs sandbox --write`);
    return 1;
  }
  obj.sandbox = { ...(obj.sandbox || {}), excludedCommands: [...list, ...missing] };
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${file}.kit-tmp`, `${JSON.stringify(obj, null, 2)}\n`);
  renameSync(`${file}.kit-tmp`, file);
  console.log(`sandbox: added ${missing.join(', ')} to sandbox.excludedCommands in ${file}. `
    + 'Only this kit folder\'s own commands leave the sandbox; Claude Code still asks before each one unless you allow it.');
  return 0;
}
