#!/usr/bin/env node
// Installs, updates and checks the kit in an app repo. Run from the KIT folder (outside the repo, so nothing in the repo
// can have changed it), in ONE process, so a hook swap halfway cannot stop the later writes:
//   node <KIT>/tools/kit.mjs install [repo] [--dry-run] [--check]   copy kit/ byte for byte, git hooks, settings, .gitignore
//   node <KIT>/tools/kit.mjs update  [repo] [--dry-run]             the same, plus: delete kit files that left the kit (to
//                                                                    .trash/) and run the migrations in tools/migrate.mjs
//   node <KIT>/tools/kit.mjs doctor  [repo]                         PASS / FIX lines (the repo's doctor plus the kit version)
//   node <KIT>/tools/kit.mjs verify|prompt|latest|signer (release.mjs), move|sandbox (move.mjs), reports (reports.mjs)
// --sandbox / --no-sandbox: merge merge/settings.local.json (the Mac sandbox) or not; default: on a Mac outside cloud sessions.
// Refuses (exit 2, nothing written) when the repo's kit is newer than this one (a downgrade), or when .claude/kit.json or a
// settings file cannot be read as one JSON object (they hold Kim's settings). --check exits 1 when a kit file differs.
// Prints NEW/UPDATED/KEPT/REMOVED/MIGRATED/WROTE lines, then a summary. Exit 2 = could not run.
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync, mkdirSync, chmodSync, renameSync, rmdirSync, realpathSync } from 'node:fs';
import { join, dirname, resolve, relative, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { V6_PATHS, MIGRATIONS, rewriteScripts } from './migrate.mjs';

const KIT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(KIT, 'kit');
const lib = await import(pathToFileURL(join(SRC, '.claude/kit/lib.mjs')).href);
const { GIT_HOOKS, GITIGNORE_BLOCK, detectStacks, cmpVersion } = lib;
const { STACKS } = await import(pathToFileURL(join(SRC, '.claude/kit/stacks.mjs')).href);

const EXECUTABLE = /^\.claude\/(hooks\/[^/]+\.(mjs|sh)|kit\/kit\.mjs)$/;
const SEED = { '.claude/learned-checks.json': 'scripts/learned-checks.json' }; // a v6 repo's rules carry over on install
// Settings entries the kit used to write and no longer does: update drops them from the repo's files (v7.5: the one gate moved
// the push ask rule and the live connector denies into the guard, and the .env read rules got exact names).
const GATED_DENY = ['execute_sql', 'apply_migration', 'run_sql*', '*delete*', 'deploy*', 'create_deployment', 'create_project', 'reset_*', 'restore_*',
  'merge_branch', 'rebase_branch', 'pause_project', 'complete_database_migration', 'request_promote', 'request_rollback', 'set_*', 'finalize_*',
  'complete_query_tuning', 'complete_rolling_release', 'suspend_*', 'update_project*', 'run_notebook', 'assign_alias', 'github_*'].map(t => `mcp__*__${t}`);
const REMOVED = {
  'permissions.ask': ['Bash(git\x20push *)'],
  'permissions.allow': ['Bash(node *)', 'Bash(node scripts/*)', 'Bash(node .claude/tools/*)', 'Bash(node -e *)', 'Bash(supabase *)', 'Bash(rustup *)', 'Bash(rustup component *)'],
  'permissions.deny': ['Read(./.env)', 'Read(./.env.*)', 'mcp__*__delete_*', 'Read(**/.env.*)', 'Read(!**/.env.example)', ...GATED_DENY],
  'sandbox.excludedCommands': [...['pull --ff-only', 'fetch --tags origin', 'checkout --detach *'].map(c => `git -C ${KIT.split(sep).join('/')} ${c}`), 'node scripts/install-tool.mjs *', 'git fetch *', 'git pull *', 'supabase *', 'docker *',
    'npm install -g *', 'npm i -g *', 'npm install --global *', 'pnpm add -g *', 'cargo install *', 'pipx install *',
    'uv tool install *', 'go install *', 'rustup *'],
};
const REMOVED_VALUES = { 'permissions.defaultMode': 'acceptEdits' }; // dropped when the kit's template no longer sets the key
// \x20, not a space (REMOVED above): v6.9's guard reads this file on the first update and blocks it if the two words of a push
// stand close together (lint-kit rule 7 keeps tools/ clear of that).
const KIT_HOOK = /\.claude\/hooks\/(run\.sh|(guard|prompt|session|statusline|stop|unlock|route)\.(m?js|sh))\b/;

class Bail extends Error {}
const bail = m => { throw new Bail(m); };
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const walk = dir => readdirSync(dir).flatMap(n => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
const json = o => `${JSON.stringify(o, null, 2)}\n`;

// Settings merge: the kit's keys win, Kim's other keys stay; arrays are unioned (minus REMOVED); the kit's hooks are
// replaced as a set (found by their .claude/hooks/ command), Kim's own hooks stay.
export function mergeSettings(mine, kit, path = '') {
  if (path === 'hooks') return mergeHooks(isObj(mine) ? mine : {}, kit);
  if (Array.isArray(kit)) {
    const gone = REMOVED[path] || [];
    const kept = (Array.isArray(mine) ? mine : []).filter(v => !gone.includes(v));
    return [...kept, ...kit.filter(v => !kept.some(k => same(k, v)))];
  }
  if (!isObj(kit)) return kit;
  const out = isObj(mine) ? { ...mine } : {};
  for (const [k, v] of Object.entries(kit)) out[k] = mergeSettings(out[k], v, path ? `${path}.${k}` : k);
  if (!path) {
    if (!kit.hooks && isObj(out.hooks)) out.hooks = mergeHooks(out.hooks, {});
    if (!kit.statusLine && KIT_HOOK.test(String(out.statusLine && out.statusLine.command))) delete out.statusLine;
    for (const [p, v] of Object.entries(REMOVED_VALUES)) {
      const [a, b] = p.split('.');
      if (isObj(out[a]) && out[a][b] === v && !(isObj(kit[a]) && b in kit[a])) delete out[a][b];
    }
  }
  return out;
}
function mergeHooks(mine, kit) {
  const out = {};
  for (const ev of new Set([...Object.keys(mine), ...Object.keys(kit)])) {
    const own = (Array.isArray(mine[ev]) ? mine[ev] : [])
      .map(e => ({ ...e, hooks: (e.hooks || []).filter(h => !KIT_HOOK.test(String(h.command || ''))) })).filter(e => e.hooks.length);
    const all = [...own, ...(kit[ev] || [])];
    if (all.length) out[ev] = all;
  }
  return out;
}

// One git hook file: the v6 script lines rewritten to the CLI (their arguments kept), the kit's lines ensured, Kim's own lines
// kept. pre-push runs the kit first (the push gate must run before anything else); the other hooks run Kim's lines first.
export function hookText(old, name, { githooks, initial = [], legacy = true }) {
  const want = GIT_HOOKS[name];
  const cmdOf = l => (l.match(/\.claude\/kit\/kit\.mjs\s+([\w-]+)/) || [])[1];
  const head = githooks ? ['#!/bin/sh', 'set -e'] : [];
  const kit = new Map(), own = [];
  const lines = old == null ? initial : (legacy ? rewriteScripts(old) : old).split('\n');
  for (const l of lines) {
    if (legacy && /node\s+(\.\/)?scripts\/(quality-ratchet|proof-gate|prove)\.mjs/.test(l)) continue;
    if (/^#!/.test(l) || /^\s*set -e\s*$/.test(l)) { if (!githooks && /^#!/.test(l) && !head.length) head.push(l); continue; }
    if (/husky\.sh/.test(l)) { head.push(l); continue; }
    const c = cmdOf(l);
    if (c && !kit.has(c)) kit.set(c, l.trim()); else own.push(l); // a second line of one command is Kim's (e.g. check --e2e)
  }
  const ordered = [...[...kit.entries()].filter(([c]) => !want.some(w => cmdOf(w) === c)).map(([, l]) => l),
    ...want.map(w => kit.get(cmdOf(w)) || w)];
  while (own.length && !own[0].trim()) own.shift();
  while (own.length && !own.at(-1).trim()) own.pop();
  const body = name === 'pre-push' ? [...ordered, ...own] : [...own, ...ordered];
  return `${[...head, ...body].join('\n')}\n`;
}

// The .gitignore: the stack's own ignores (outside the block) and the kit's block, replaced in place.
export function gitignoreText(old, stacks) {
  const lines = old ? old.replace(/\n$/, '').split('\n') : [];
  const start = lines.findIndex(l => l.startsWith('# >>> AI tooling'));
  const end = start < 0 ? -1 : lines.findIndex((l, i) => i > start && l.startsWith('# <<< AI tooling'));
  const before = start < 0 ? lines.slice() : lines.slice(0, start);
  const after = start < 0 ? [] : lines.slice(end < 0 ? lines.length : end + 1);
  const add = stacks.flatMap(s => (STACKS.find(x => x.id === s) || {}).ignores || []).filter(l => !before.includes(l) && !after.includes(l));
  while (before.length && !before.at(-1).trim()) before.pop();
  const pre = [...before, ...add];
  return `${[...pre, ...(pre.length ? [''] : []), ...GITIGNORE_BLOCK, ...after].join('\n')}\n`;
}

export function run(cmd, argv) {
  const flags = new Set(argv.filter(a => a.startsWith('--')));
  const target = resolve(argv.find(a => !a.startsWith('--')) || '.');
  const dry = flags.has('--dry-run'), check = flags.has('--check'), update = cmd === 'update';
  const sandbox = flags.has('--sandbox') || (!flags.has('--no-sandbox') && process.platform === 'darwin' && process.env.CLAUDE_CODE_REMOTE !== 'true');
  const at = rel => join(target, rel);
  const exists = rel => existsSync(at(rel));
  const read = rel => readFileSync(at(rel), 'utf8');
  const readObj = (rel, what) => {
    if (!exists(rel)) return {};
    let v;
    try { v = JSON.parse(read(rel)); } catch (e) { bail(`${rel} is not valid JSON (${e.message}). It holds ${what}, so it is never overwritten: fix it, then run again.`); }
    if (!isObj(v)) bail(`${rel} must hold one JSON object. Fix it, then run again.`);
    return v;
  };

  // Preflight: everything that can refuse runs before the first write.
  if (!existsSync(SRC)) bail(`kit files missing at ${SRC} (broken install: clone the kit again)`);
  if (!existsSync(join(target, '.git'))) bail(`${target} is not the root of a git repo`);
  if (target === KIT) bail('refusing to install the kit into itself');
  const version = readFileSync(join(KIT, 'VERSION'), 'utf8').trim();
  const cfg = readObj('.claude/kit.json', "this repo's kit settings");
  const cfgBefore = json(cfg);
  if (cfg.version && cmpVersion(cfg.version, version) > 0)
    bail(`this repo has kit v${cfg.version}, newer than this kit (v${version}). Move the kit to that release first (INSTALL.md); installing would downgrade the repo.`);
  const settings = readObj('.claude/settings.json', "Kim's Claude Code settings");
  const local = sandbox ? readObj('.claude/settings.local.json', "this machine's sandbox settings") : null;
  const manifest = JSON.parse(readFileSync(join(SRC, '.claude/kit/manifest.json'), 'utf8'));
  const keep = new Set(manifest.keep || []);
  const oldManifest = exists('.claude/kit/manifest.json') ? (() => { try { return JSON.parse(read('.claude/kit/manifest.json')); } catch { return {}; } })() : null;
  // On a v6 layout (every v6 kit wrote its version; written last, so a cut-off update still counts as v6 next time).
  const preV7 = !!cfg.version && cmpVersion(cfg.version, '7.0-dev') < 0;
  if (update) {
    const hasKit = oldManifest || V6_PATHS.some(exists);
    if (!hasKit) bail(`no kit in ${target}: install it first (node ${KIT}/tools/kit.mjs install ${target})`);
    if (!oldManifest && (!cfg.version || cmpVersion(cfg.version, '6.0') < 0))
      bail(`this repo's kit is older than v6.0 (.claude/kit.json has ${cfg.version ? `v${cfg.version}` : 'no version'}). update covers v6.0 and later. `
        + `Reinstall instead: node ${KIT}/tools/kit.mjs install ${target}, then /project-setup in Claude Code, and delete the old kit files it lists.`);
  }

  const out = [];
  const say = (tag, text) => out.push(`${tag.padEnd(8)} ${text}`);
  const write = (rel, data, mode) => {
    if (dry || check) return;
    mkdirSync(dirname(at(rel)), { recursive: true });
    writeFileSync(at(rel), data);
    if (mode) chmodSync(at(rel), mode);
  };
  const trashed = [];
  const trash = rel => {
    trashed.push(rel);
    if (dry || check) return;
    let to = join(target, '.trash', 'kit-update', rel);
    for (let n = 2; existsSync(to); n++) to = join(target, '.trash', 'kit-update', `${rel}.${n}`);
    mkdirSync(dirname(to), { recursive: true });
    renameSync(at(rel), to);
  };

  // 1) Kit files, byte for byte.
  const files = walk(SRC).map(p => relative(SRC, p).split(sep).join('/')).sort();
  const count = { NEW: 0, UPDATED: 0, SAME: 0, KEPT: 0, REMOVED: 0 };
  for (const rel of files) {
    const seed = SEED[rel] && !exists(rel) && exists(SEED[rel]) ? at(SEED[rel]) : null;
    const data = readFileSync(seed || join(SRC, rel));
    const state = !exists(rel) ? 'NEW' : keep.has(rel) ? 'KEPT' : Buffer.compare(readFileSync(at(rel)), data) === 0 ? 'SAME' : 'UPDATED';
    count[state]++;
    if (state !== 'SAME') say(state, rel);
    if (state === 'NEW' || state === 'UPDATED') write(rel, data, EXECUTABLE.test(rel) ? 0o755 : 0);
    else if (EXECUTABLE.test(rel) && !dry && !check) chmodSync(at(rel), 0o755);
  }
  if (check) {
    console.log(out.join('\n') + (out.length ? '\n' : '') + `install: kit v${version} · ${count.NEW} new · ${count.UPDATED} updated · ${count.SAME} same (check only)`);
    return count.NEW + count.UPDATED ? 1 : 0;
  }

  if (update) {
    // 2) Migrations (state-based, tools/migrate.mjs), then 3) kit files that left the kit.
    const io = {
      exists, read, cfg, defaults: JSON.parse(readFileSync(join(SRC, '.claude/kit/defaults.json'), 'utf8')),
      write: (rel, text) => write(rel, text), trash, say, kitHas: rel => files.includes(rel),
      list: rel => { try { return readdirSync(at(rel)); } catch { return []; } },
    };
    for (const m of MIGRATIONS) if (preV7 || !m.legacy) m.run(io);
    const old = new Set([...Object.keys((oldManifest && oldManifest.files) || {}), ...(preV7 ? V6_PATHS : [])]);
    for (const rel of [...old].sort()) {
      if (files.includes(rel) || keep.has(rel) || trashed.includes(rel) || !exists(rel)) continue;
      trash(rel); count.REMOVED++; say('REMOVED', `${rel} (moved to .trash/kit-update/)`);
    }
    if (!dry) for (const rel of trashed) { // folders the deletes left empty
      for (let d = dirname(at(rel)); d.startsWith(target + sep) && existsSync(d) && !readdirSync(d).length; d = dirname(d)) rmdirSync(d);
    }
  }

  // 4) Git hooks: Husky when the repo has it, else .githooks with core.hooksPath.
  const pkg = exists('package.json') ? (() => { try { return JSON.parse(read('package.json')); } catch { return null; } })() : null;
  const huskyDep = !!pkg && ['dependencies', 'devDependencies'].some(k => isObj(pkg[k]) && 'husky' in pkg[k]);
  const husky = exists('.husky') || huskyDep;
  const hookDir = husky ? '.husky' : '.githooks';
  for (const name of Object.keys(GIT_HOOKS)) {
    const rel = `${hookDir}/${name}`;
    const old = exists(rel) ? read(rel) : null;
    const text = hookText(old, name, { githooks: !husky, legacy: preV7, initial: !husky && name === 'pre-commit' ? ['node .claude/kit/kit.mjs check --only format,lint --if-present'] : [] });
    if (text !== old) { write(rel, text, 0o755); say('WROTE', `${rel}${old == null ? '' : ' (kit lines)'}`); }
    else if (!dry && process.platform !== 'win32' && !(statSync(at(rel)).mode & 0o100)) chmodSync(at(rel), 0o755);
  }
  const hooksPath = String(spawnSync('git', ['config', '--get', 'core.hooksPath'], { cwd: target, encoding: 'utf8' }).stdout || '').trim();
  if (!husky && hooksPath !== '.githooks') {
    if (!dry) spawnSync('git', ['config', 'core.hooksPath', '.githooks'], { cwd: target });
    say('WROTE', `git config core.hooksPath .githooks${hooksPath ? ` (was ${hooksPath})` : ''}`);
  }
  if (huskyDep && !(isObj(pkg.scripts) && pkg.scripts.prepare)) {
    pkg.scripts = { ...(isObj(pkg.scripts) ? pkg.scripts : {}), prepare: 'husky' };
    write('package.json', json(pkg)); say('WROTE', 'package.json "prepare": "husky" (a fresh clone turns the git hooks on)');
  }
  if (husky && !huskyDep) say('NOTE', '.husky/ found but husky is not in package.json: add it (npm i -D husky) or the hooks never run');

  // 5) Settings: the kit's keys merged into the repo's files (settings.local.json only where the sandbox applies).
  const tpl = rel => JSON.parse(readFileSync(join(KIT, 'merge', rel), 'utf8').split('<KIT>').join(KIT.split(sep).join('/')));
  for (const [rel, mine] of [['.claude/settings.json', settings], ...(local ? [['.claude/settings.local.json', local]] : [])]) {
    const next = mergeSettings(mine, tpl(rel.split('/').pop()));
    if (!same(next, mine)) { write(rel, json(next)); say('WROTE', `${rel} (kit keys merged, yours kept)`); }
  }

  // 6) .gitignore block, REVIEW.md when missing (Kim's once written), kit version last (a cut-off run is redone next time).
  const gi = exists('.gitignore') ? read('.gitignore') : null;
  const giNext = gitignoreText(gi, detectStacks(target));
  if (giNext !== gi) { write('.gitignore', giNext); say('WROTE', '.gitignore (kit block)'); }
  if (!exists('REVIEW.md') && existsSync(join(KIT, 'templates/REVIEW.md'))) {
    write('REVIEW.md', readFileSync(join(KIT, 'templates/REVIEW.md'))); say('NEW', 'REVIEW.md (from the template: fill in its commented lines)');
  }
  cfg.version = version;
  if (json(cfg) !== cfgBefore) { write('.claude/kit.json', json(cfg)); say('WROTE', `.claude/kit.json (version ${version})`); }

  if (out.length) console.log(out.join('\n'));
  const changed = out.filter(l => !/^(NOTE|KEPT)/.test(l)).length;
  console.log(`${cmd}: kit v${version} · ${count.NEW} new · ${count.UPDATED} updated · ${count.REMOVED} removed · ${count.SAME} same · `
    + `${count.KEPT} kept · ${changed ? `${changed} change(s)` : 'nothing to change'}${dry ? ' (dry run: nothing written)' : ''}`);
  return 0;
}

async function doctor(argv) {
  const named = argv[0] && !argv[0].startsWith('--');
  const target = resolve(named ? argv[0] : '.');
  if (!existsSync(join(target, '.git'))) bail(`${target} is not the root of a git repo`);
  process.chdir(target);
  const mod = await import(pathToFileURL(join(SRC, '.claude/kit/cmd/doctor.mjs')).href);
  return mod.main(['--kit', KIT, ...argv.slice(named ? 1 : 0)]);
}

export async function main([cmd, ...argv]) {
  try {
    if (cmd === 'doctor') return await doctor(argv);
    if (cmd === 'install' || cmd === 'update') return run(cmd, argv);
    if (['verify', 'prompt', 'latest', 'signer'].includes(cmd)) return (await import('./release.mjs')).main(cmd, argv);
    if (cmd === 'move' || cmd === 'sandbox') return (await import('./move.mjs'))[cmd](argv);
    if (cmd === 'reports') return (await import('./reports.mjs')).main(argv);
    const usage = 'usage: node <KIT>/tools/kit.mjs <install|update|doctor> [repo] [--dry-run] [--check] [--sandbox|--no-sandbox] | move | sandbox | reports | verify | prompt | latest | signer (see tools/)';
    if (['--help', '-h', 'help'].includes(cmd)) { console.log(usage); return 0; }
    console.error(usage);
    return 2;
  } catch (e) {
    if (e instanceof Bail) { console.error(`${cmd}: ${e.message}`); return 2; }
    if (e instanceof lib.Exit) return e.code;
    console.error(`${cmd}: ${e && e.stack ? e.stack : e}`);
    if (cmd === 'install' || cmd === 'update') { // a crash, not a refusal: a kit failure report in the repo (bug.mjs)
      const target = resolve(argv.find(a => !a.startsWith('--')) || '.');
      try { (await import(pathToFileURL(join(SRC, '.claude/kit/cmd/bug.mjs')).href)).autoReport(target, { area: cmd, title: `kit ${cmd} crashed`,
        command: `node <KIT>/tools/kit.mjs ${cmd} ${argv.join(' ')}`, expected: `${cmd} finishes or refuses with a reason before writing (tools/kit.mjs)`,
        actual: 'it threw an error it does not handle; some files may be written', error: String(e && e.stack ? e.stack : e) }); } catch {}
    }
    return 2;
  }
}

// Real path: Node names this module by it, so a KIT under a symlink (a Mac's /var) still runs.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) process.exitCode = await main(process.argv.slice(2));
