// Every check in ONE plain command (shell chains make Claude Code ask for approval on every run).
//   node .claude/kit/kit.mjs check [--fast] [--fix]   format, lint, typecheck, test, build (--fast: no build; --fix: auto-fix
//                                                     first), learned checks, data safety, floor guard (report only here)
//   node .claude/kit/kit.mjs check --e2e [spec...]    also end-to-end: Playwright (starts local Supabase, installs the browser)
//                                                     or checks.e2e from .claude/kit.json
//   node .claude/kit/kit.mjs check --only a,b [--if-present] | --skip a,b | --list   pick steps (--if-present: a missing step
//                                                     is skipped, not failed) | leave steps out | print the steps, run nothing
// Steps come from stacks.mjs; .claude/kit.json "checks" wins ({"test": "cargo test --features cli", "build": false}; a string
// is split on spaces, no shell). A full run with no format, lint, typecheck or test step FAILS ("allowNone": true for a repo
// with no code). Full logs: .trash/logs/<step>.log.
import { existsSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { exit, readJson, readText, parseArgs, settings, cmdWords } from '../lib.mjs';
import { STACKS, detectData } from '../stacks.mjs';

const ORDER = ['format', 'lint', 'typecheck', 'test', 'build'];
const REAL = ['format', 'lint', 'typecheck', 'test'];
const KIT = ['node', '.claude/kit/kit.mjs'];
const byOrder = (a, b) => ORDER.indexOf(a.base) - ORDER.indexOf(b.base);
const logOf = name => `.trash/logs/${name.replace(/[^\w.-]/g, '_')}.log`;
const indent = lines => lines.map(l => `  ${l}`).join('\n');

// The repo's steps: { stacks, steps (the stack steps after .claude/kit.json "checks"), all (what a run would do, in order) }.
// A step's cmd null = a tool the stack needs is missing, which fails, so it is never read as a pass.
function plan(flag, specs, custom) {
  const has = f => existsSync(f);
  const onPath = c => !spawnSync(c, ['--version'], { stdio: 'ignore' }).error;
  const ctx = { has, read: readText, readJson, onPath, works: (c, a) => !spawnSync(c, a, { stdio: 'ignore' }).status, files: () => readdirSync('.') };
  const stacks = STACKS.filter(s => s.detect(has)).map(s => ({ id: s.id, ...s.checks(ctx) }));
  // One stack: plain names (lint, test). More (a Tauri app): the others get a suffix (test:rust); "--only test" runs them all.
  let steps = stacks.flatMap((s, i) => s.steps.map(([n, cmd, from, mode]) => ({ name: i === 0 ? n : `${n}:${s.id}`, base: n, cmd, from, mode })));
  for (const [k, v] of Object.entries(custom)) {
    if (k === 'allowNone' || k === 'e2e' || k === 'fix') continue;
    steps = steps.filter(s => s.name !== k);
    if (v !== false && v != null) steps.push({ name: k, base: k.split(':')[0], cmd: cmdWords(v), from: '.claude/kit.json checks' });
  }
  steps.sort(byOrder);

  const all = [];
  const fixes = custom.fix ? [cmdWords(custom.fix)] : stacks.map(s => s.fix).filter(Boolean);
  if (flag('--fix')) fixes.forEach((c, i) => all.push({ name: i ? `fix:${i + 1}` : 'fix', base: 'fix', cmd: c, from: 'auto-fix' }));
  all.push(...steps.filter(s => !(flag('--fast') && s.base === 'build')));
  all.push({ name: 'learned', base: 'learned', cmd: [...KIT, 'learned'], from: 'kit' });
  const data = detectData('.'); // Supabase, Neon or Postgres: RLS, client secrets, read-only database MCP
  if (data.length) all.push({ name: 'data', base: 'data', cmd: [...KIT, 'data'], from: `kit (${data.join(', ')})` });
  all.push({ name: 'floor', base: 'floor', cmd: [...KIT, 'floor', '--worktree'], from: 'kit (report only here)' });
  if (flag('--e2e') || flag('e2e')) {
    if (custom.e2e) all.push({ name: 'e2e', base: 'e2e', cmd: [...cmdWords(custom.e2e), ...specs], from: '.claude/kit.json checks.e2e' });
    else if (['playwright.config.ts', 'playwright.config.js', 'playwright.config.mjs'].some(has)) {
      if (has('supabase/config.toml')) all.push({ name: 'database', base: 'e2e', cmd: 'database', from: 'local Supabase' }); // never a linked or remote project
      all.push({ name: 'browser', base: 'e2e', cmd: ['npx', '--no-install', 'playwright', 'install', 'chromium'], from: 'Playwright' }); // matches the installed version
      all.push({ name: 'e2e', base: 'e2e', cmd: ['npx', '--no-install', 'playwright', 'test', '--reporter=line', ...(specs.length ? ['--max-failures=1'] : []), ...specs], from: 'Playwright' });
    } else all.push({ name: 'e2e', base: 'e2e', cmd: null, from: 'no end-to-end checks here: add a Playwright config (web UI) or "e2e" to .claude/kit.json checks (e.g. "cargo test --test cli")' });
  }
  return { stacks, steps, all };
}

const exec = c => spawnSync(c[0], c.slice(1), { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, FORCE_COLOR: '0', CARGO_TERM_COLOR: 'never', CI: process.env.CI || '' } });
function runStep({ cmd, mode }) {
  let r;
  if (cmd === 'database') { // local Supabase must be up for e2e: start it when `supabase status` says it is not
    const bin = spawnSync('supabase', ['--version']).error ? ['npx', '--no-install', 'supabase'] : ['supabase'];
    r = exec([...bin, 'status']);
    if (r.status !== 0) r = exec([...bin, 'start']);
  } else r = exec(cmd);
  if (r.error && r.status == null) r = { status: 127, stdout: '', stderr: `${cmd[0]}: ${r.error.code === 'ENOENT' ? 'command not found' : r.error.message}` };
  if (mode === 'emptyOutput' && r.status === 0 && String(r.stdout).trim()) r = { status: 1, stdout: `not formatted:\n${r.stdout}`, stderr: '' };
  return { status: r.status ?? r.signal, out: `${r.stdout || ''}${r.stderr || ''}`.replace(/\x1b\[[0-9;]*m/g, '') };
}

export async function main(argv) {
  const args = parseArgs(argv, { lists: ['--only', '--skip'] });
  const only = args.values['--only'] || [], skip = args.values['--skip'] || [];
  const cfg = settings('check');
  // A bad .claude/kit.json could drop or rename a step without a word: refuse to run instead (exit 2 = could not run).
  if (cfg.errors.length && !args.has('--list')) { console.log('check: fix .claude/kit.json first (errors above); nothing was checked'); exit(2); }
  const custom = cfg.value.checks;
  const { stacks, steps, all } = plan(f => (f === 'e2e' ? only.includes('e2e') : args.has(f)), args.has('--e2e') ? args._ : [], custom);
  const stackList = stacks.map(s => s.id).join(', ');
  const real = steps.filter(s => REAL.includes(s.base));

  if (args.has('--list')) {
    console.log(`stacks: ${stackList || 'none found'}`);
    for (const s of all) console.log(`${s.name.padEnd(16)} ${s.cmd ? (s.cmd === 'database' ? 'supabase status / start' : s.cmd.join(' ')) : 'MISSING'}  (${s.from})`);
    if (!real.length && !custom.allowNone) console.log('WARNING: no format, lint, typecheck or test step: a full run fails until .claude/kit.json "checks" names them');
    return 0;
  }

  const picked = s => only.some(o => s.name === o || s.base === o || s.name.startsWith(`${o}:`));
  const chosen = (only.length ? all.filter(picked) : all).filter(s => !skip.some(k => s.name === k || s.base === k));
  let failed = 0;
  if (!only.length && !real.length && !custom.allowNone) {
    failed++;
    console.log(`FAIL checks: no format, lint, typecheck or test step found (stacks: ${stackList || 'none'}). `
      + 'Name the commands in .claude/kit.json "checks" (e.g. {"test": "cargo test"}), or set "allowNone": true for a repo with no code.');
  }
  if (!chosen.length) {
    // --if-present (the pre-commit hook): a repo without these steps has nothing to check here; a step it has still runs.
    if (only.length && args.has('--if-present')) { console.log(`check: no ${only.join(' or ')} step in this repo (skipped)`); return 0; }
    console.log(only.length ? `check: no step "${only.join(',')}" in this repo (see --list)` : `check: ${failed ? 'nothing checked' : 'nothing to run'}`);
    return only.length || failed ? 1 : 0;
  }
  mkdirSync('.trash/logs', { recursive: true });
  for (const step of chosen) {
    const { name, cmd, from } = step;
    if (!cmd) { failed++; console.log(`FAIL ${name}: ${from}`); continue; }
    const t = Date.now(), r = runStep(step), secs = ((Date.now() - t) / 1000).toFixed(1);
    writeFileSync(logOf(name), r.out);
    if (r.status === 0) { console.log(`PASS ${name} (${secs}s)`); continue; }
    const lines = r.out.trim().split('\n');
    if (name === 'floor' && r.status === 1) { console.log(`NOTE floor (${secs}s): the change lowers the bar; the commit will be refused unless it is fixed or has a Floor-exception line:\n${indent(lines.slice(0, 12))}`); continue; }
    failed++;
    console.log(`FAIL ${name} (exit ${r.status}, ${secs}s) - last lines, full log ${logOf(name)}:\n${indent(lines.slice(-15))}`);
    if (name === 'browser' || name === 'database') break; // no browser or database, no e2e
  }
  console.log(failed ? `check: ${failed} step(s) failed` : 'check: all passed');
  return failed ? 1 : 0;
}
