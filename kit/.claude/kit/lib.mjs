// Shared helpers for the kit's commands and hooks: git, JSON files, flags, "is this Claude", AI lines, kit.json.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
export { isTestFile, detectStacks } from './stacks.mjs';

export const KIT_HOME = dirname(fileURLToPath(import.meta.url)); // this installed kit folder (absolute)
// Folders the kit installs and owns: the guard protects them and the floor guard skips them.
export const KIT_PREFIXES = ['.claude/kit/', '.claude/hooks/', '.claude/agents/', '.claude/rules/', '.claude/skills/', '.claude/output-styles/', '.claude/tools/'];
// What a delete or move must never take away, nor a folder that holds it (trash refuses; the guard checks globs too).
export const KIT_KEEP = [...KIT_PREFIXES, '.claude/settings.json', '.claude/settings.local.json', '.claude/state/', '.claude/loop.md',
  '.githooks/', '.husky/', '.github/workflows/', 'CLAUDE.md', 'REVIEW.md', 'skills-lock.json', '.gitignore'];
export const holdsKit = rel => {
  const r = String(rel).replace(/\\/g, '/').replace(/^(\.\/)+|\/+$/g, '').toLowerCase();
  if (/^\.claude\/skills\/verify-(?!ticket(\/|$))/.test(r)) return false; // a web app's own verify skill
  return !r || r === '.' || KIT_KEEP.some(k => (k = k.toLowerCase().replace(/\/$/, '')) === r || r.startsWith(`${k}/`) || k.startsWith(`${r}/`));
};

// The lines the kit's git hooks run (the installer writes them into .husky/ or .githooks/). data --staged exits 0 at once in a
// repo with no database, so one added later is covered too.
export const GIT_HOOKS = {
  'pre-commit': ['node .claude/kit/kit.mjs secrets', 'node .claude/kit/kit.mjs learned', 'node .claude/kit/kit.mjs deps --staged', 'node .claude/kit/kit.mjs data --staged'],
  'commit-msg': ['node .claude/kit/kit.mjs identity "$1"', 'node .claude/kit/kit.mjs floor "$1"'],
  'pre-push': ['node .claude/kit/kit.mjs push-gate', 'node .claude/kit/kit.mjs check'],
  'post-commit': ['node .claude/kit/kit.mjs trash --empty --quiet || true'],
};
// The kit's block in .gitignore (the installer writes it; the guard keeps these lines; doctor checks them).
export const GITIGNORE_BLOCK = ['# >>> AI tooling (managed by the project-setup kit)', '.env', '.env.*', '!.env.example', 'CLAUDE.local.md',
  '.claude/settings.local.json', '.claude/state/', '.claude/worktrees/', '.trash/', '.conductor/', '# <<< AI tooling'];

// "7.0" > "7.0-dev" > "6.9": numbers first, then a version with a suffix (a dev build) counts as lower.
export function cmpVersion(a, b) {
  const parse = v => { const [nums, suffix = ''] = String(v).split('-'); return { n: nums.split('.').map(x => parseInt(x, 10) || 0), suffix }; };
  const x = parse(a), y = parse(b);
  for (let i = 0; i < Math.max(x.n.length, y.n.length); i++) if ((x.n[i] || 0) !== (y.n[i] || 0)) return (x.n[i] || 0) - (y.n[i] || 0);
  return x.suffix === y.suffix ? 0 : !x.suffix ? 1 : !y.suffix ? -1 : x.suffix < y.suffix ? -1 : 1;
}

export class Exit extends Error {
  constructor(code) { super(`exit ${code}`); this.code = code; }
}
// Ends the running command with this exit code (kit.mjs catches it); never call process.exit inside a command.
export const exit = code => { throw new Exit(code); };

// git: stdout, or null when it fails (okCodes: exit codes that count as success). throws: raise instead of null.
export function git(args, { cwd, env, input, okCodes = [0], throws = false } = {}) {
  const r = spawnSync('git', args, { cwd, env, input, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: [input == null ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
  if (!r.error && okCodes.includes(r.status)) return r.stdout;
  if (!throws) return null;
  const e = new Error(`git ${args.join(' ')}: ${String(r.stderr || (r.error && r.error.message) || '').trim()}`);
  e.stderr = r.stderr; e.status = r.status;
  throw e;
}
export const repoRoot = (cwd = '.') => (git(['rev-parse', '--show-toplevel'], { cwd }) || '').trim() || null;

export const readJson = (path, fallback = {}) => { try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return fallback; } };
export const writeJson = (path, obj) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, `${JSON.stringify(obj, null, 2)}\n`); };
export const readText = path => { try { return readFileSync(path, 'utf8'); } catch { return ''; } };
// Shell-ish words: split on spaces; unq drops one pair of outer quotes. cmdWords: a command from settings (an array as is, a string split).
export const words = s => s.split(/\s+/).filter(Boolean);
export const unq = a => a.replace(/^['"]|['"]$/g, '');
export const cmdWords = v => (Array.isArray(v) ? v.map(String) : words(String(v).trim()));

// Flags: `values` take the next word, `lists` a comma list, `multi` may repeat; other --words are flags; the rest is positional (_).
export function parseArgs(argv, { values = [], lists = [], multi = [] } = {}) {
  const out = { _: [], flags: new Set(), values: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (values.includes(a)) out.values[a] = argv[++i];
    else if (lists.includes(a)) out.values[a] = String(argv[++i] || '').split(',').filter(Boolean);
    else if (multi.includes(a)) (out.values[a] ||= []).push(argv[++i]);
    else if (a.startsWith('--')) out.flags.add(a);
    else out._.push(a);
  }
  out.has = f => out.flags.has(f) || Object.hasOwn(out.values, f);
  return out;
}

// AI attribution lines: stripped from commit messages (identity) and refused in pushed commits (push gate, CI).
export const AI_LINE = [
  /co-authored-by:.*(anthropic\.com|\bclaude\b)/i,
  /^\s*claude-session:/i,
  /generated with \[?claude code/i,
  /claude\.ai\/code\/session_/i,
];
export const hasAiLine = text => String(text).split('\n').some(l => AI_LINE.some(re => re.test(l)));

// Was this command started by Claude Code? Its variables, or a Claude Code process among the parents (so a script that drops
// the variables is still caught): one process-table read (ps, or PowerShell on Windows); an unreadable table counts as no.
const claudeProc = (name, args = '') => /^claude(-code)?(\.exe)?$/i.test(name) || /@anthropic-ai[\\/]claude-code\b/.test(args)
  || args.split(/\s+/).slice(0, 2).some(a => /^claude(-code)?(\.exe)?$/i.test(a.split(/[\\/]/).pop()));
// procs: Map(pid -> { ppid, name, args }); true when a Claude Code process is among pid's ancestors (40 levels at most).
export function claudeInChain(procs, pid) {
  for (let i = 0; i < 40 && procs.has(pid); i++) {
    const p = procs.get(pid);
    if (claudeProc(String(p.name || ''), String(p.args || ''))) return true;
    pid = p.ppid;
  }
  return false;
}
function processTable() {
  if (process.platform === 'win32') {
    const r = spawnSync('powershell', ['-NoProfile', '-Command',
      'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,CommandLine | ConvertTo-Json -Compress'], { encoding: 'utf8', timeout: 15000 });
    try { return new Map([].concat(JSON.parse(r.stdout)).map(p => [p.ProcessId, { ppid: p.ParentProcessId, name: p.Name, args: p.CommandLine }])); } catch { return null; }
  }
  const r = spawnSync('ps', ['-A', '-o', 'pid=', '-o', 'ppid=', '-o', 'args='], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const rows = String(r.stdout || '').split('\n').map(l => l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/)).filter(Boolean);
  return rows.length ? new Map(rows.map(m => [Number(m[1]), { ppid: Number(m[2]), name: m[3].split(/\s+/)[0].split('/').pop(), args: m[3] }])) : null;
}
const claudeParent = () => { const t = processTable(); return !!t && claudeInChain(t, process.ppid); };
export const isClaude = (env = process.env) =>
  env.CLAUDECODE === '1' || !!env.CLAUDE_CODE_ENTRYPOINT || !!env.CLAUDE_CODE_SESSION_ID || claudeParent();

// Another coding agent (Codex, Cursor, Gemini CLI...): a variable it sets (is-ai-agent's list, Gemini CLI docs) or its process
// among the parents; what gave it away, or ''. Not CURSOR_TRACE_ID: Cursor's own terminal sets it for Kim too.
const AGENT_VARS = ['CURSOR_AGENT', 'GEMINI_CLI', 'CODEX_SANDBOX', 'CODEX_THREAD_ID', 'CODEX_CI', 'AUGMENT_AGENT', 'CLINE_ACTIVE', 'OPENCODE_CLIENT', 'ANTIGRAVITY_AGENT'];
const agentName = a => (String(a).split(/[\\/]/).pop().match(/^(codex|cursor-agent|gemini|opencode)(\.exe)?$/i) || [])[1];
export function agentInChain(procs, pid) {
  for (let i = 0; i < 40 && procs.has(pid); i++) {
    const { ppid, name, args = '' } = procs.get(pid);
    const hit = agentName(name || '') || String(args).split(/\s+/).slice(0, 2).map(agentName).find(Boolean) || (/@openai[\\/]codex\b|@google[\\/]gemini-cli\b/.exec(args) || [])[0];
    if (hit) return hit.toLowerCase().replace(/^@openai.*/, 'codex').replace(/^@google.*/, 'gemini');
    pid = ppid;
  }
  return '';
}
export function otherAgent(env = process.env, procs = processTable()) {
  const a = String(env.AGENT || '').trim(), p = procs ? agentInChain(procs, process.ppid) : '';
  return (a && `AGENT=${a}`) || (env.CURSOR_EXTENSION_HOST_ROLE === 'agent-exec' && 'CURSOR_EXTENSION_HOST_ROLE=agent-exec')
    || AGENT_VARS.find(k => env[k]) || (p && `a ${p} process`);
}

// The JSON Schema subset kit.schema.json uses (type, enum, minimum, maximum, pattern, items, properties, required,
// patternProperties, additionalProperties). Returns ["path: what is wrong", ...].
const typeOf = v => (v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v);
export function validate(value, schema, path = '') {
  const errs = [], at = path || '(top)';
  if (schema.type) {
    const want = [].concat(schema.type), got = typeOf(value);
    if (!want.includes(got) && !(got === 'integer' && want.includes('number'))) return [`${at}: ${JSON.stringify(value)} is ${got}, expected ${want.join(' or ')}`];
  }
  if (schema.enum && !schema.enum.some(e => e === value)) errs.push(`${at}: ${JSON.stringify(value)} is not one of ${schema.enum.join(', ')}`);
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) errs.push(`${at}: ${value} is below ${schema.minimum}`);
    if (schema.maximum !== undefined && value > schema.maximum) errs.push(`${at}: ${value} is above ${schema.maximum}`);
  }
  if (typeof value === 'string' && schema.pattern && !new RegExp(schema.pattern).test(value)) errs.push(`${at}: "${value}" does not match ${schema.pattern}`);
  if (Array.isArray(value) && schema.items) value.forEach((v, i) => errs.push(...validate(v, schema.items, `${path}[${i}]`)));
  if (typeOf(value) === 'object') {
    for (const k of schema.required || []) if (!Object.hasOwn(value, k)) errs.push(`${at}: "${k}" is missing`);
    for (const [k, v] of Object.entries(value)) {
      const sub = path ? `${path}.${k}` : k;
      const pat = Object.entries(schema.patternProperties || {}).find(([re]) => new RegExp(re).test(k));
      if (schema.properties && Object.hasOwn(schema.properties, k)) errs.push(...validate(v, schema.properties[k], sub));
      else if (pat) errs.push(...validate(v, pat[1], sub));
      else if (schema.additionalProperties === false) errs.push(`${sub}: unknown key`);
      else if (typeof schema.additionalProperties === 'object') errs.push(...validate(v, schema.additionalProperties, sub));
    }
  }
  return errs;
}

const isObj = v => typeOf(v) === 'object';
const merge = (base, over) => {
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = isObj(v) && isObj(base[k]) ? merge(base[k], v) : v;
  return out;
};

// defaults.json overridden by the repo's .claude/kit.json, checked against kit.schema.json. A top-level key with an error
// keeps its default, so a typo never turns into a setting. Commands print the errors; doctor fails on them.
export function config(root = '.') {
  const defaults = readJson(join(KIT_HOME, 'defaults.json'));
  const schema = readJson(join(KIT_HOME, 'kit.schema.json'));
  const file = join(root, '.claude', 'kit.json');
  let user = {};
  const errors = [];
  if (existsSync(file)) {
    try { user = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { errors.push(`.claude/kit.json is not valid JSON (${e.message}): every setting is the default`); }
    if (!isObj(user)) { errors.push('.claude/kit.json must hold one JSON object: every setting is the default'); user = {}; }
  }
  const found = validate(user, schema);
  errors.push(...found.map(e => `.claude/kit.json ${e}`));
  const bad = new Set(found.map(e => e.split(/[.:[\s]/)[0]));
  const good = Object.fromEntries(Object.entries(user).filter(([k]) => !bad.has(k)));
  return { value: merge(defaults, good), errors };
}
// config() for a command: the errors go to stderr, prefixed with the command's name.
export function settings(who, root = '.') {
  const c = config(root);
  for (const e of c.errors) console.error(`${who}: ${e}`);
  return c;
}
