// Is this repo's kit set up right? Read-only; one line per check: PASS, FIX (with the exact command) or INFO (Kim's own
// settings that code cannot see). Exit 1 when any line says FIX.
//   node .claude/kit/kit.mjs doctor [--platform darwin|linux|win32]   in the repo (cloud sessions too)
//   node <KIT>/tools/kit.mjs doctor [repo]                           the same, plus the kit version against the KIT clone
import { readFileSync, existsSync, statSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { GATED_TOOLS, GATED_MATCHER } from '../danger.mjs';
import { parseArgs, readJson, readText, git, config, cmpVersion, GIT_HOOKS, GITIGNORE_BLOCK } from '../lib.mjs';

const CLAUDE_MIN = '2.1.300'; // first Claude Code with worktree.baseRef and the rules the kit relies on (onFailure: 2.1.295)
const NODE_MIN = 20; // the oldest Node the kit CI tests (Node 18 is past its end of life)
const LEGACY_KEYS = /^\.claude\/kit\.json (usageGuard|untilDone|review|mutation\.off|budget\.(normalAt|smallAt|smallBatch|stopAt5h|weeklyNetAt|freshMinutes)\w*)\b/; // update migrates
const OLD_KIT = ['.claude/hooks/guard.js', 'scripts/push-gate.mjs', 'scripts/quality-ratchet.mjs', '.claude/tools/test-hooks.mjs', '.claude/tools/apply-models.mjs'];

export async function main(argv) {
  const args = parseArgs(argv, { values: ['--kit', '--platform'] });
  const KIT = args.values['--kit'];
  const platform = args.values['--platform'] || process.platform;
  const cloud = process.env.CLAUDE_CODE_REMOTE === 'true';
  const UPDATE = KIT ? `node ${KIT}/tools/kit.mjs update .` : '/project-setup update'; // in the repo: what Kim types
  const lines = [];
  const pass = what => lines.push(`PASS ${what}`);
  const fix = (what, cmd) => lines.push(`FIX  ${what} -> ${cmd}`);
  const info = what => lines.push(`INFO ${what}`);
  const has = rel => existsSync(rel);

  // Node and Claude Code
  const node = Number(process.versions.node.split('.')[0]);
  node >= NODE_MIN ? pass(`Node ${process.versions.node}`) : fix(`Node ${process.versions.node} is older than ${NODE_MIN}`, 'install Node 22 LTS (https://nodejs.org)');
  if (cloud) info('Claude Code version: not checked in a cloud session');
  else {
    const r = spawnSync('claude', ['--version'], { encoding: 'utf8', timeout: 15000 });
    const v = (String(r.stdout || '').match(/(\d+\.\d+\.\d+)/) || [])[1];
    if (!v) info('Claude Code version: `claude` not found on PATH, not checked');
    else cmpVersion(v, CLAUDE_MIN) >= 0 ? pass(`Claude Code ${v}`) : fix(`Claude Code ${v} is older than ${CLAUDE_MIN}`, 'claude update');
  }

  // Kit files against the installed manifest, and leftovers of the v6 layout
  const manifest = readJson('.claude/kit/manifest.json', null);
  if (!manifest || !manifest.files) fix('kit manifest .claude/kit/manifest.json missing', UPDATE);
  else {
    const keep = new Set(manifest.keep || []);
    const bad = Object.entries(manifest.files).filter(([rel, sha]) => !keep.has(rel)
      && (!has(rel) || createHash('sha256').update(readFileSync(rel)).digest('hex') !== sha)).map(([rel]) => rel);
    bad.length ? fix(`${bad.length} kit file(s) missing or changed: ${bad.slice(0, 4).join(', ')}${bad.length > 4 ? ', ...' : ''}`, UPDATE)
      : pass(`kit files match the manifest (v${manifest.version}, ${Object.keys(manifest.files).length} files)`);
  }
  const old = OLD_KIT.filter(has);
  if (old.length) fix(`old v6 kit files left: ${old.join(', ')}`, UPDATE);

  // CLAUDE.md and notes that run a script no longer there (the v6 kit commands that update rewrites)
  let notes = [];
  try { notes = readdirSync('.claude/memory').filter(f => f.endsWith('.md')).map(f => `.claude/memory/${f}`); } catch {}
  const stale = ['CLAUDE.md', ...notes].flatMap(rel => [...new Set([...readText(rel).matchAll(/\bnode\s+(?:\.\/)?((?:scripts|\.claude\/tools)\/[\w-]+\.mjs)/g)].map(m => m[1]))]
    .filter(f => !has(f)).map(f => `${rel} names ${f}`));
  if (stale.length) fix(`stale commands: ${stale.join('; ')} (gone)`, UPDATE);

  // .claude/kit.json and the kit version
  const cfg = config('.');
  const legacy = cfg.errors.filter(e => LEGACY_KEYS.test(e));
  if (legacy.length) fix(`.claude/kit.json has v6 keys (${legacy.map(e => e.split(' ')[1].replace(/:$/, '')).join(', ')})`, UPDATE);
  const LOCK = '(protected: Kim says "I authorize")';
  for (const e of cfg.errors.filter(e => !LEGACY_KEYS.test(e)).slice(0, 5)) {
    const key = (e.match(/^\.claude\/kit\.json ([^:\s]+):/) || [])[1];
    fix(e, !key ? `rewrite .claude/kit.json as one valid JSON object ${LOCK}` : /: unknown key$/.test(e) ? `delete "${key}" from .claude/kit.json ${LOCK}`
      : `set "${key}" in .claude/kit.json to a valid value, or delete it for the default ${LOCK}`);
  }
  if (!cfg.errors.length) pass('.claude/kit.json valid');
  const mk = cfg.value.marks || {};
  if (!mk.owner) info('build marks off: no marks.owner in .claude/kit.json (/project-setup asks who owns the app)');
  else ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'COPYING'].some(has) ? pass(`build marks: owner ${mk.owner}, LICENSE present`) : fix('build marks on, no LICENSE', 'node .claude/kit/kit.mjs marks init');
  const repoVersion = readJson('.claude/kit.json').version;
  if (manifest && repoVersion !== manifest.version) fix(`.claude/kit.json says v${repoVersion || '?'}, the installed files are v${manifest.version}`, UPDATE);
  if (KIT) {
    const kitVersion = readText(join(KIT, 'VERSION')).trim();
    const cmp = cmpVersion(repoVersion || '0', kitVersion);
    if (cmp < 0) fix(`kit v${repoVersion || '?'} here, v${kitVersion} in ${KIT}`, UPDATE);
    else if (cmp > 0) fix(`this repo has kit v${repoVersion}, newer than ${KIT} (v${kitVersion})`, `paste v${repoVersion}'s install line (INSTALL.md)`);
    else pass(`kit v${kitVersion}, same as ${KIT}`);
  }

  // Identity: identity.json and git config agree
  const id = readJson('.claude/identity.json', null);
  if (!id || !id.name || !id.email) fix('.claude/identity.json missing (Kim\'s name and email)', '/project-setup (it asks once)');
  else {
    const gc = k => (git(['config', '--get', k]) || '').trim();
    gc('user.email') === id.email ? pass(`git user.email = ${id.email}`) : fix(`git user.email is "${gc('user.email')}", identity.json says ${id.email}`, `git config user.email "${id.email}"`);
    if (gc('user.name') !== id.name) fix(`git user.name is "${gc('user.name')}", identity.json says ${id.name}`, `git config user.name "${id.name}"`);
  }

  // Git hooks: installed, active, and calling the CLI
  const dir = has('.husky') ? '.husky' : has('.githooks') ? '.githooks' : null;
  const hooksPath = (git(['config', '--get', 'core.hooksPath']) || '').trim();
  if (!dir) fix('git hooks not installed (.githooks/ or .husky/)', UPDATE);
  else {
    if (dir === '.githooks' && hooksPath !== '.githooks') fix(`git hooks off (core.hooksPath is "${hooksPath}")`, 'git config core.hooksPath .githooks');
    if (dir === '.husky' && !['.husky', '.husky/_'].includes(hooksPath)) fix(`Husky hooks off (core.hooksPath is "${hooksPath}")`, 'npx husky');
    const wrong = [];
    for (const [name, want] of Object.entries(GIT_HOOKS)) {
      const rel = `${dir}/${name}`, text = readText(rel);
      const cmds = want.map(w => w.match(/kit\.mjs\s+([\w-]+)/)[1]);
      if (!text) wrong.push(`${name} missing`);
      else if (cmds.some(c => !new RegExp(`\\.claude/kit/kit\\.mjs\\s+${c}\\b`).test(text))) wrong.push(`${name} lacks ${cmds.filter(c => !text.includes(`kit.mjs ${c}`)).join(', ')}`);
      else if (/node\s+(\.\/)?scripts\/[\w-]+\.mjs/.test(text)) wrong.push(`${name} still calls scripts/*.mjs`);
      else if (platform !== 'win32' && process.platform !== 'win32' && !(statSync(rel).mode & 0o100)) wrong.push(`${name} not executable`);
    }
    wrong.length ? fix(`git hooks: ${wrong.join('; ')}`, UPDATE) : pass(`git hooks in ${dir}/ call the kit CLI`);
  }

  // Settings: the kit's hooks, the one gate, worktrees from HEAD
  const s = readJson('.claude/settings.json', null);
  if (!s) fix('.claude/settings.json missing or not valid JSON', UPDATE);
  else {
    const missing = Object.entries((manifest && manifest.hooks) || {}).flatMap(([ev, names]) => names.filter(n =>
      !(ev === 'statusLine' ? String(s.statusLine && s.statusLine.command).includes(n)
        : (s.hooks && s.hooks[ev] || []).some(e => (e.hooks || []).some(h => String(h.command).includes(n))))).map(n => `${ev} ${n}`));
    missing.length ? fix(`settings lack the kit hooks: ${missing.join(', ')}`, UPDATE) : pass('settings run the kit hooks');
    const g = (s.hooks && s.hooks.PreToolUse || []).find(e => (e.hooks || []).some(h => /guard\.mjs/.test(String(h.command))));
    g && String(g.matcher).includes(GATED_MATCHER) && g.hooks.some(h => h.onFailure === 'block') ? pass('one gate: the guard sees the live connector tools and blocks when it fails')
      : fix('the guard hook lacks the live connector tools or onFailure "block" (the one gate)', UPDATE);
    const shut = [...(s.permissions && s.permissions.deny || []), ...(s.permissions && s.permissions.ask || [])].filter(r => /^Bash\(git push\b/.test(r) || GATED_TOOLS.some(t => r === `mcp__*__${t}`));
    if (shut.length) info(`${shut.join(', ')}: a deny or ask rule on a gated action; "I authorize" cannot lift a deny, and an ask adds a click (yours to keep)`);
    s.worktree && s.worktree.baseRef === 'head' ? pass('swarm worktrees start from HEAD') : fix('worktree.baseRef is not "head": swarm workers miss unpushed commits', UPDATE);
    const mode = s.permissions && s.permissions.defaultMode;
    if (mode === 'acceptEdits') fix('permissions.defaultMode acceptEdits (an old kit default) switches auto mode off', UPDATE);
    else if (mode) info(`permissions.defaultMode is "${mode}" (yours): it replaces auto mode in this repo`);
  }
  if (platform === 'darwin' && !cloud) {
    const sb = readJson('.claude/settings.local.json').sandbox || {};
    const deny = (sb.filesystem && sb.filesystem.denyRead) || [];
    sb.enabled && sb.failIfUnavailable && deny.includes('~/.config/project-setup-kit') ? pass('Mac sandbox on, fails closed, unlock key unreadable')
      : fix('Mac sandbox: needs enabled, failIfUnavailable and the unlock key folder in denyRead', KIT ? `${UPDATE} --sandbox` : UPDATE);
  }

  // Checks, REVIEW.md, .gitignore
  const list = spawnSync(process.execPath, ['.claude/kit/kit.mjs', 'check', '--list'], { encoding: 'utf8', timeout: 60000 });
  if (list.status !== 0) fix(`check --list failed: ${(list.stdout + list.stderr).trim().split('\n')[0].slice(0, 120)}`, 'fix the .claude/kit.json lines above, then node .claude/kit/kit.mjs check --list');
  else if (/^WARNING: no format/m.test(list.stdout)) fix('no format, lint, typecheck or test step: a full check fails', `add "checks": {"test": "<your test command>"} to .claude/kit.json, or "allowNone": true in checks for a repo with no code ${LOCK}`);
  else pass(`checks: ${list.stdout.split('\n').filter(l => /^(format|lint|typecheck|test)\b/.test(l)).map(l => l.split(/\s+/)[0]).join(', ') || 'allowNone'}`);
  const sm = spawnSync(process.execPath, ['.claude/kit/kit.mjs', 'smoke'], { encoding: 'utf8', timeout: 120000 });
  sm.status === 0 ? pass('hooks run here (smoke: guard, Stop, status line)')
    : fix(`hooks misbehave: ${(String(sm.stdout).match(/^FAIL .*/gm) || ['smoke did not run']).join('; ').replace(/FAIL /g, '')}`, `Node where hooks find it (GUIDE section 6), else ${UPDATE}`);
  has('REVIEW.md') ? pass('REVIEW.md present') : fix('REVIEW.md missing (the review rules)', UPDATE);
  const gi = readText('.gitignore').split('\n').map(l => l.trim());
  const lost = GITIGNORE_BLOCK.filter(l => !l.startsWith('#') && !gi.includes(l));
  lost.length ? fix(`.gitignore lacks ${lost.join(' ')}`, UPDATE) : pass('.gitignore has the kit block');

  // CI on GitHub: actions pinned by commit, the history secret scan, the data check where a database is used
  const pkg = readText('package.json'), dataStack = has('supabase') || /"(@supabase\/[\w-]+|@neondatabase\/[\w-]+|pg|postgres)"/.test(pkg);
  let flows = [];
  try { flows = readdirSync('.github/workflows').filter(f => /\.ya?ml$/.test(f)); } catch {}
  if (flows.length) {
    const ci = flows.map(f => [f, readText(`.github/workflows/${f}`)]), all = ci.map(x => x[1]).join('\n'), gaps = [];
    const loose = ci.flatMap(([f, t]) => [...t.matchAll(/^\s*-?\s*uses:\s*([^\s#'"]+)/gm)].map(m => m[1])
      .filter(u => !/^(\.|docker:)/.test(u) && !/@[0-9a-f]{40}$/.test(u)).map(u => `${f}: ${u}`));
    if (loose.length) gaps.push(`actions not pinned by commit (${loose.slice(0, 3).join(', ')}${loose.length > 3 ? ', ...' : ''})`);
    if (!/gitleaks/.test(all)) gaps.push('no history secret scan');
    if (dataStack && !/kit\.mjs data\b/.test(all)) gaps.push('no data check');
    if (existsSync('supabase/migrations') && !/kit\.mjs db rehearse\b/.test(all)) gaps.push('no migration rehearsal and apply jobs (db-rehearsal, db-apply)');
    gaps.length ? fix(`CI: ${gaps.join('; ')}`, `/project-setup update (refreshes CI from ${KIT || 'the kit'}/merge/ci.yml, keeps your own jobs)`)
      : pass(`CI: actions pinned by commit, history secret scan${dataStack ? ', data check' : ''}`);
  }

  // Kim's own settings that no code here can see
  info('GitHub (Kim, once per repo): ruleset on main (no force push, no delete), a v* tag ruleset, secret scanning and push protection on, MFA');
  if (has('supabase') || /@supabase\//.test(pkg))
    info('Supabase (Kim): MFA, a second owner, new publishable/secret keys with the legacy ones off, Security Advisor clean, PITR for personal data');
  if (/@neondatabase\//.test(pkg)) info('Neon (Kim): MFA, a second owner, the production branch marked protected');

  const fixes = lines.filter(l => l.startsWith('FIX')).length;
  console.log(`${lines.join('\n')}\ndoctor: ${lines.filter(l => l.startsWith('PASS')).length} pass · ${fixes} fix · ${lines.filter(l => l.startsWith('INFO')).length} info`);
  return fixes ? 1 : 0;
}
