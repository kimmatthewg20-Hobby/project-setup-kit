// Shared helpers for the kit's commands and hooks. One copy of each: git, JSON files, flags, "is this Claude", AI lines.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname } from 'node:path';
export { isTestFile, detectStacks } from './stacks.mjs';

export const KIT_DIR = '.claude/kit';
// Folders the kit installs and owns: the guard protects them and the floor guard skips them.
export const KIT_PREFIXES = ['.claude/kit/', '.claude/hooks/', '.claude/agents/', '.claude/rules/', '.claude/skills/', '.claude/output-styles/', '.claude/tools/'];

// The lines the kit's git hooks run (the installer writes them into .husky/ or .githooks/).
export const GIT_HOOKS = {
  'pre-commit': ['node .claude/kit/kit.mjs secrets', 'node .claude/kit/kit.mjs learned', 'node .claude/kit/kit.mjs deps --staged'],
  'commit-msg': ['node .claude/kit/kit.mjs identity "$1"', 'node .claude/kit/kit.mjs floor "$1"'],
  'pre-push': ['node .claude/kit/kit.mjs push-gate', 'node .claude/kit/kit.mjs check'],
};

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
export const gitOk = (args, opts) => git(args, opts) !== null;
export const repoRoot = (cwd = '.') => (git(['rev-parse', '--show-toplevel'], { cwd }) || '').trim() || null;

export const readJson = (path, fallback = {}) => { try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return fallback; } };
export const writeJson = (path, obj) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, `${JSON.stringify(obj, null, 2)}\n`); };
export const readText = path => { try { return readFileSync(path, 'utf8'); } catch { return ''; } };

// Flags: `values` take the next word, `lists` a comma list, `multi` may repeat. Anything else starting with -- is a flag;
// the rest is positional (_).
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

// Was this command started by Claude Code? Its variables, or a Claude Code process among the parents (a script that drops
// the variables is still caught). A parent walk that cannot run counts as "not Claude": the variables already said no.
const claudeProc = (name, args = '') => /^claude(-code)?(\.exe)?$/i.test(name) || /@anthropic-ai[\\/]claude-code\b/.test(args);
function claudeParent() {
  if (process.platform === 'win32') {
    const r = spawnSync('powershell', ['-NoProfile', '-Command',
      'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,CommandLine | ConvertTo-Json -Compress'], { encoding: 'utf8', timeout: 15000 });
    let list;
    try { list = [].concat(JSON.parse(r.stdout)); } catch { return false; }
    const byId = new Map(list.map(p => [p.ProcessId, p]));
    let pid = process.ppid;
    for (let i = 0; i < 40 && byId.has(pid); i++) {
      const p = byId.get(pid);
      if (claudeProc(String(p.Name || ''), String(p.CommandLine || ''))) return true;
      pid = p.ParentProcessId;
    }
    return false;
  }
  let pid = process.ppid;
  for (let i = 0; i < 40 && pid > 1; i++) {
    const r = spawnSync('ps', ['-o', 'ppid=', '-o', 'args=', '-p', String(pid)], { encoding: 'utf8' });
    const m = String(r.stdout || '').trim().match(/^(\d+)\s+(.*)$/);
    if (!m) return false;
    if (m[2].split(/\s+/).slice(0, 2).some(a => claudeProc(a.split('/').pop())) || claudeProc('', m[2])) return true;
    pid = Number(m[1]);
  }
  return false;
}
export const isClaude = (env = process.env) =>
  env.CLAUDECODE === '1' || !!env.CLAUDE_CODE_ENTRYPOINT || !!env.CLAUDE_CODE_SESSION_ID || claudeParent();
