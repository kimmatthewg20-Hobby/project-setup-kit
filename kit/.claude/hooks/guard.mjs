#!/usr/bin/env node
// PreToolUse guard: exit 2 blocks (stderr starts with the rule id and is logged to .claude/state/guard.log), exit 0 allows.
// Settings carry what they can natively (deny rules, sandbox); this keeps what needs the repo or a rewrite: hook skips, history
// rewrites, git exec options, secrets, protected files, Kim's identity, installs (deps.mjs installRisk), rm -> trash, no unlock
// words in scheduled or relayed prompts, and the one gate: a plain `git push`, a live command (danger.mjs) or a live connector
// tool (GATED_TOOLS) runs only after Kim's signed "I authorize", and then with no extra click (the guard allows it; logged).
// Wrapped commands and the code interpreters run are checked too.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import * as unlock from './unlock.mjs';
import { KIT_PREFIXES, readJson as readJsonAt, words, unq, holdsKit } from '../kit/lib.mjs';
import { DANGER, gatedTool } from '../kit/danger.mjs';
import { installRisk } from '../kit/cmd/deps.mjs';
import { autoReport } from '../kit/cmd/bug.mjs';

class Block extends Error { constructor(id, msg) { super(msg); this.id = id; } }
const no = (id, msg) => { throw new Block(id, msg); };
const ENV_MSG = 'touching a secrets file (.env). Use .env.example for the names; a value you need comes from Kim (in an unattended run, note it in problems.md and go on).';
const LOCKED = 'Kim unlocks it with "I authorize" or /project-setup.';
const GATE_MSG = 'It needs Kim\'s own "I authorize" in his current message (then it runs with no extra click). Ask him in one line; in an unattended run, note it in problems.md and go on.';
const allowed = why => ({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow', permissionDecisionReason: `project guard: ${why}` } });
const FILE_TOOLS = /^(Read|Grep|Glob|NotebookRead|Write|Edit|MultiEdit|NotebookEdit)$/;
const UNLOCK_PATH = /\.config[\\/]+project-setup-kit\b|\bunlock\.key\b|\bKIT_UNLOCK_DIR\b/i;
const UNLOCK_WORDS = /\bi\s+authori[sz]e\b|(^|\n|<command-name>)\s*\/?(?:[\w-]+:)?project-setup\b/i;
const ENV_FILE = /(^|[\s'"=:(,/])\.env(?!\.example\b)(\.[\w*.-]*|\*)?(?=$|[\s'"),;|&])/;
const HEREDOC = /<<-?\s*(['"]?)(\w+)\1[^\n]*\n([\s\S]*?)\n\s*\2(?=\s|$)/g;
const DB_FILES = ['supabase/migrations', 'supabase/config.toml', 'prisma/schema.prisma', 'drizzle.config.ts', 'drizzle.config.js', 'drizzle.config.mjs'];
const hasDatabase = root => DB_FILES.some(f => fs.existsSync(path.join(root, f)));
const strings = v => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : []);

// Git flags: ab('--no-verify', 6) matches every abbreviation git accepts from 6 characters on (--no-v, --no-ve, ...).
const ab = (word, min) => word.slice(0, min) + [...word.slice(min)].reduceRight((acc, ch) => `(?:${ch.replace(/-/g, '\\-')}${acc})?`, '');
const flag = (...alts) => new RegExp(`\\s(?:${alts.join('|')})(?=[\\s=]|$)`);
const short = letters => new RegExp(`\\s-[a-zA-Z]*[${letters}][a-zA-Z]*(?=\\s|$)`);
// [subcommand, test on its arguments (with a space on each side), rule id, what]. Checked whatever Kim said.
const GIT_RULES = [
  [/./, flag(ab('--no-verify', 6)), 'git-no-verify', 'skipping the git hooks (--no-verify in any spelling)'],
  [/^commit$/, short('n'), 'git-no-verify', 'skipping the git hooks (commit -n)'],
  [/./, flag(ab('--upload-pack', 5), ab('--receive-pack', 6), ab('--exec', 5)), 'git-exec-flag', 'a git option that runs a program (--upload-pack, --receive-pack, --exec)'],
  [/^clone$/, /\s-u(?=\s|$)/, 'git-exec-flag', 'a git option that runs a program (clone -u)'],
  [/^rebase$/, short('x'), 'git-exec-flag', 'rebase running commands (-x)'],
  [/^push$/, a => flag(ab('--force', 5), '--force-[\\w-]*', ab('--mirror', 4), ab('--delete', 4), ab('--prune', 5)).test(a) || short('fd').test(a) || /\s[+:]\S/.test(a),
    'git-force-push', 'force push, mirror or deleting remote branches'],
  [/^reset$/, flag(ab('--hard', 4)), 'git-reset-hard', 'git reset --hard'],
  [/^clean$/, a => short('f').test(a) || flag(ab('--force', 3)).test(a), 'git-clean', 'git clean -f'],
  [/^branch$/, a => short('D').test(a) || ((short('d').test(a) || /\s--de\w*/.test(a)) && (short('f').test(a) || /\s--fo\w*/.test(a))), 'git-branch-delete', 'force-deleting a branch'],
  [/^(checkout|switch)$/, a => flag(ab('--force', 4), ab('--discard-changes', 4)).test(a) || short('f').test(a), 'git-discard', 'discarding changes (checkout or switch --force)'],
  [/^(checkout|restore)$/, a => /\s(\.\/?|\*|:\/\S*)(?=\s|$)/.test(a) && !(/\s--staged(?=\s|$)/.test(a) && !/\s(--worktree|-W)(?=\s|$)/.test(a)), 'git-discard', 'discarding all changes'],
  [/^update-ref$/, a => /\s--stdin(?=\s|$)/.test(a) || !/^\s*(-\S+\s+)*refs\/kit\//.test(a), 'git-history', 'moving or deleting a ref with update-ref (only refs/kit/)'],
  [/^reflog$/, /^\s*(expire|delete)\b/, 'git-history', 'expiring the reflog'],
  [/^gc$/, flag(ab('--prune', 5)), 'git-history', 'git gc --prune'],
  [/^(filter-branch|filter-repo|replace|prune)$/, /./, 'git-history', 'rewriting or pruning history'],
  [/^stash$/, /^\s*(drop|clear)\b/, 'git-history', 'dropping a stash'],
  [/^tag$/, a => short('df').test(a) || flag(ab('--delete', 4), ab('--force', 3)).test(a), 'git-history', 'deleting or moving a tag'],
];
// git config keys that run programs, redirect remotes or load other config, and variables that do the same.
const GIT_EXEC_KEY = /^(include|includeif)\.|^alias\.|^(diff|merge|filter|gpg|sequence|credential|url)\.|^core\.(hookspath|fsmonitor|sshcommand|editor|pager|askpass|gitproxy|attributesfile|worktree)$|\.(helper|command|program|cmd|textconv|clean|smudge|process|external|insteadof|pushinsteadof)$/i;
const GIT_ENV = /(^|\s)(GIT_CONFIG\w*|GIT_SSH(_COMMAND)?|GIT_EXEC_PATH|GIT_ASKPASS|GIT_EXTERNAL_DIFF|GIT_PAGER|GIT_EDITOR|GIT_SEQUENCE_EDITOR|GIT_PROXY_COMMAND|GIT_TEMPLATE_DIR|GIT_DIR|GIT_WORK_TREE)=/;
const GLOBAL_VAL = /^(-C|-c|--git-dir|--work-tree|--namespace|--config-env|--exec-path|--super-prefix)$/;
function parseGit(seg) {
  const w = words(seg.replace(/^(\S+=\S*\s+)*/, ''));
  if (w[0] !== 'git') return null;
  const globals = [];
  let i = 1;
  for (; i < w.length && w[i].startsWith('-'); i++) { globals.push(w[i]); if (GLOBAL_VAL.test(w[i])) globals.push(w[++i] || ''); }
  const args = w.slice(i + 1);
  return { globals, sub: w[i] || '', args, a: ` ${args.join(' ')} ` };
}

// Commands hidden inside other commands: bash -c '...', eval '...', and the strings a node/python one-liner runs.
const innerCommands = text => {
  const out = [];
  for (const m of text.matchAll(/\b(?:bash|sh|zsh|dash|ksh|fish)\s+(?:-[a-zA-Z]+\s+)*?-[a-zA-Z]*c[a-zA-Z]*\s+(['"])((?:(?!\1)[^\\]|\\.)*)\1/g)) out.push(m[2]);
  for (const m of text.matchAll(/\beval\s+(['"])((?:(?!\1)[^\\]|\\.)*)\1/g)) out.push(m[2]);
  if (/(child_process|exec(Sync|File|FileSync)?\s*\(|spawn(Sync)?\s*\(|os\.system|subprocess|popen|system\s*\(|\$\(|`)/.test(text))
    for (const m of text.matchAll(/(['"`])((?:(?!\1)[^\\]|\\.)*)\1/g)) if (/\s/.test(m[2])) out.push(m[2]);
  return out;
};
// Wrappers that only run the command after them (timeout 60 git push, env git push, /usr/bin/git push, xargs git ...).
const WRAP = /^(?:\S+=\S*\s+|(?:sudo|doas)(?:\s+-\S+)*\s+|env(?:\s+-[iu0]\S*(?:\s+(?![-\w]+=)[^\s-]\S*)?|\s+-\S+)*\s+(?=\S)|(?:command|builtin|exec|nohup|time|eval|caffeinate|stdbuf|nice|ionice|chronic|unbuffer|setsid|flock)(?:\s+-\S+(?:\s+\d+)?)*\s+|timeout(?:\s+-\S+(?:\s+\S+)?)*\s+\S+\s+|watch(?:\s+-\S+(?:\s+\S+)?)*\s+|xargs(?:\s+-\S+(?:\s+\S+)?)*\s+)/;
const unwrap = seg => {
  let s = seg, prev;
  do { prev = s; s = s.replace(WRAP, '').replace(/^\\/, '').replace(/^(?:\.?\/)?(?:[\w.-]+\/)*(?=[\w.-]+(\s|$))/, m => (m.includes('/') ? '' : m)); } while (s !== prev);
  return s;
};
// The wrappers a plain `git push` may keep (the ones Claude Code itself strips before it matches Bash rules).
const NATIVE_WRAP = /^(?:\S+=\S*\s+|(?:timeout(?:\s+-\S+)*\s+\S+|time|nice(?:\s+-n\s*\S+|\s+-\S+)*|nohup|stdbuf(?:\s+-\S+)*|command|builtin)\s+)/;
// Shell words with their quotes, and top-level command segments (quotes and $(...) kept whole).
const qwords = s => s.match(/(?:[^\s'"`\\]|\\.|'[^']*'?|"(?:[^"\\]|\\.)*"?|`[^`]*`?)+/g) || [];
const topSegs = t => {
  const out = []; let cur = '', q = '', depth = 0;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) { cur += ch; if (ch === '\\' && q === '"') cur += t[++i] || ''; else if (ch === q) q = ''; continue; }
    if (ch === '\\') { cur += ch + (t[++i] || ''); continue; }
    if (/['"`]/.test(ch)) q = ch;
    else if (ch === '(' && t[i - 1] === '$') depth++;
    else if (ch === ')' && depth) depth--;
    else if (!depth && /[;&|\n]/.test(ch)) { out.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  return [...out, cur.trim()].filter(Boolean);
};
const split0 = s => s.split(/\|\||&&|[;|\n`]|\$\(/).map(x => x.replace(/^[({\s]+/, '').replace(/[)}\s&]+$/, '').trim()).filter(Boolean);
const RUNNER = /^(?:(?:npx|bunx|pnpx)(?:\s+-\S+)*\s+|(?:pnpm|yarn|npm)\s+(?:dlx|exec|x)\s+(?:--\s+)?|bun\s+x\s+)/;
// The program a segment runs once runners are taken off: npx/pnpm dlx/bunx/corepack, and `pnpm|yarn|bun <cli>` (their bin form).
const bin = x => {
  const t = x.replace(/^corepack\s+/, '').replace(RUNNER, ''), m = t.match(/^(?:pnpm|yarn|bun)\s+(?=(\S+))/);
  return m && DANGER.some(d => d.cli.test(m[1]) && d.id !== 'publish') ? t.slice(m[0].length) : t;
};
const INTERP = /^(?:node|nodejs|python[\d.]*|ruby|perl|bun|deno|tsx|ts-node|php|(?:ba|z|da|k)?sh)$/;
const WRITES = /writeFile|appendFile|rename|rmSync|\brm\(|unlink|copyFile|cpSync|createWriteStream|symlink|truncate|chmod|\.write\(|write_text|write_bytes|shutil\.|os\.(remove|replace|rename|unlink)|open\([^)]*['"][wax]\+?b?['"]|\bmv\b|\bcp\b|\btee\b|>{1,2}/;
const WRITE_CALL = /(?:writeFile|appendFile|rmSync|\brm|unlink|rename|copyFile|cpSync|\bcp|createWriteStream|symlink|truncate|chmod|\bopen|write_text|write_bytes|os\.(?:remove|replace|rename|unlink)|shutil\.\w+|\bPath)(?:Sync)?\s*\(([^;\n]{0,300})/g;
const SECRET_WORDS = '(SECRET|TOKEN|PASSWORD|PASSWD|SERVICE_ROLE|PRIVATE_KEY|API_KEY|DATABASE_URL|DB_URL)';
const SECRET_PRINT = new RegExp(`\\$\\{?\\w*${SECRET_WORDS}\\w*|process\\.env\\.\\w*${SECRET_WORDS}|environ\\[['"]?\\w*${SECRET_WORDS}`, 'i');
const ENV_DUMP = /\/proc\/[\w$]+\/environ|\b(console\.\w+|print|JSON\.stringify|Object\.(entries|values)|util\.inspect|pprint|puts|p)\s*\(\s*(process\.env|os\.environ|ENV|dict\(os\.environ\))\s*[,)]|\s-p\s+['"]?process\.env['"]?(\s|$)/;
const DEL_HOW = 'Delete with `node .claude/kit/kit.mjs trash <path>...` as its own command (no cd, variables or find -delete); it is undoable until the next commit. A plain rm (or several joined by && or ;) is turned into it by itself.';

export function decide(input, { root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd(), env = process.env, now = Date.now() } = {}) {
  const tool = input.tool_name || '';
  const ti = input.tool_input || {};
  const readJson = f => readJsonAt(path.join(root, f));
  const auth = unlock.read(root, String(input.session_id || ''), { allowEnv: true });
  const within = (t, min) => typeof t === 'number' && now - t < min * 60 * 1000;
  const canPush = !!auth.session && within(auth.authorizeAt, unlock.LIFE.authorizeMin);
  const canSetup = !!auth.session && within(auth.setupAt, unlock.LIFE.setupMin);
  const canEdit = canPush || canSetup;

  // Protected: the kit's folders (lib.mjs KIT_PREFIXES; a web app's own verify-<app> skill stays writable), settings, state,
  // git hooks, CI, review rules, root CLAUDE.md, .claude/loop.md (a bare /loop's prompt), and a run's run.json (only run.mjs
  // writes it). Case-insensitive, as macOS is.
  const kitDirs = KIT_PREFIXES.filter(p => p !== '.claude/skills/').map(p => new RegExp(`(^|/)${p.slice(0, -1).replace(/\./g, '\\.')}(/|$)`, 'i'));
  const PROTECTED = [...kitDirs, /(^|\/)\.claude\/settings(\.local)?\.json$/i, /(^|\/)\.claude\/state(\/|$)/i,
    /(^|\/)\.claude\/(identity|git|kit|learned-checks)\.json$/i, /^(\.\/)?\.claude\/loop\.md$/i, /(^|\/)\.(husky|githooks)(\/|$)/i, /(^|\/)REVIEW\.md$/i,
    /^(\.\/)?(CLAUDE\.md|skills-lock\.json)$/i, /(^|\/)\.github\/workflows(\/|$)/i,
    /(^|\/)\.scratch\/.+\/run\.json$/i, /(^|\/)\.claude\/skills(\/(?!verify-(?!ticket(\/|$))[^/]+)|$)/i,
    /(^|\/)\.claude\/worktrees\/[^/]+\/(CLAUDE\.md|skills-lock\.json)$/i];
  const rootSlash = path.resolve(root).replace(/\\/g, '/').replace(/\/?$/, '/');
  const norm = p => { // as the shell sees it: quotes off, ./ // and .. folded, relative to the repo
    let s = String(p).replace(/\\/g, '/').replace(/^['"]|['"]$/g, '');
    if (s.toLowerCase().startsWith(rootSlash.toLowerCase())) s = s.slice(rootSlash.length);
    if (/^~|[$`]/.test(s)) return s;
    const r = path.relative(root, path.resolve(root, s)).replace(/\\/g, '/');
    return r.startsWith('../') || r === '..' || path.isAbsolute(r) ? s : r;
  };
  const isProtected = p => PROTECTED.some(re => re.test(norm(p)));
  // A shell word as the paths it names: braces and globs expanded against the repo (bash rules: * skips dot names).
  const braces = (t, n = 0) => { const m = n < 6 && t.match(/^(.*?)\{([^{}]*,[^{}]*)\}(.*)$/); return m ? m[2].split(',').flatMap(x => braces(m[1] + x + m[3], n + 1)) : [t]; };
  const segRe = g => new RegExp(`^${g.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.').replace(/\[!/g, '[^')}$`, 'i');
  const expand = word => braces(unq(String(word))).flatMap(a => {
    if (!/[*?[]/.test(a) || /^~|[$`]/.test(a)) return [norm(a)];
    let found = [''];
    for (const g of norm(a).split('/')) {
      found = found.flatMap(d => {
        if (!/[*?[]/.test(g)) return [d ? `${d}/${g}` : g];
        let names = [];
        try { names = fs.readdirSync(path.resolve(root, d || '.')); } catch {}
        return names.filter(n => segRe(g).test(n) && (g.startsWith('.') || !n.startsWith('.'))).map(n => (d ? `${d}/${n}` : n));
      });
    }
    return [norm(a), ...found];
  });
  const covers = p => isProtected(p) || holdsKit(norm(p)); // is or holds a kit file (for deletes and moves)
  const isGitignore = p => /^(\.\/)?\.gitignore$/i.test(norm(p));
  const keyMsg = 'the kit\'s unlock key or signed unlocks (~/.config/project-setup-kit). Only the prompt hook uses them.';

  // Tools that carry a prompt or a message (scheduled tasks, wake-ups, messages to sessions, subagents): never the unlock words.
  // Live connector tools (danger.mjs GATED_TOOLS) pass the one gate: Kim's signed "I authorize" in his current message.
  if (tool !== 'Bash' && !FILE_TOOLS.test(tool)) {
    if (strings(ti).some(s => UNLOCK_WORDS.test(s)))
      no('prompt-unlock', `a scheduled or relayed prompt that says "I authorize" or starts /project-setup (${tool}). Only Kim's own typed message unlocks.`);
    const gate = gatedTool(tool);
    if (!gate) return {};
    if (!canPush) no('live-tool', `${tool}, a live database, deploy, branch, project or delete tool. ${GATE_MSG}`
      + (/sql|migration/.test(gate) ? ' A schema change is a migration file instead: CI applies it after Kim\'s push.' : ''));
    return { out: allowed(`Kim's "I authorize" lets ${tool} run`), gate: 'live-tool' };
  }

  if (tool !== 'Bash') {
    const p = ti.file_path || ti.notebook_path || ti.path || '';
    if ([p, ti.glob, ti.pattern].some(x => x && UNLOCK_PATH.test(String(x)))) no('unlock-key', keyMsg);
    if (/^(Read|Grep|Glob|NotebookRead)$/.test(tool)) return {}; // .env and the unlock folder: settings.json Read deny rules
    const after = () => { // the file as this edit would leave it, or null
      if (tool === 'Write') return String(ti.content || '');
      let text;
      try { text = fs.readFileSync(path.resolve(root, String(p)), 'utf8'); } catch { return null; }
      const edits = tool === 'MultiEdit' ? ti.edits || [] : tool === 'Edit' ? [ti] : null;
      if (!edits) return null;
      for (const e of edits) {
        const o = String(e.old_string || ''), n = String(e.new_string || '');
        if (!o || !text.includes(o)) return null;
        text = e.replace_all ? text.split(o).join(n) : text.replace(o, () => n);
      }
      return text;
    };
    const rel = norm(p);
    const before = () => { try { return fs.readFileSync(path.resolve(root, rel), 'utf8'); } catch { return null; } };
    if (/^(\.\/)?CLAUDE\.md$/i.test(rel) && !canEdit) { // /deliver and /reflect add lines under `## Learned rules`; the rest is Kim's
      const outside = t => String(t).replace(/^## Learned rules[^\n]*\n[\s\S]*?(?=^## |(?![\s\S]))/m, '## Learned rules\n');
      const b = before(), next = after();
      if (b === null || next === null || !/^## Learned rules/m.test(b) || outside(b) !== outside(next))
        no('claude-md', `changing CLAUDE.md outside its \`## Learned rules\` section (one rule line at a time with Edit is fine). ${LOCKED}`);
      return {};
    }
    if (isGitignore(rel) && !canEdit) { // free to edit, but the lines that keep secrets and kit state out of git stay
      const lines = t => new Set(String(t).split(/\r?\n/).map(l => l.trim()));
      const KEEP = ['.env', '.env.*', '.claude/settings.local.json', '.claude/state/', '.trash/'];
      const had = lines(before() || ''), next = after(), will = next === null ? null : lines(next);
      const unignores = will && [...will].some(l => /^!/.test(l) && !had.has(l) && l !== '!.env.example' && /\.env|\.claude|\.trash|\.pem|\.key|identity/i.test(l));
      if (will === null || KEEP.some(l => had.has(l) && !will.has(l)) || unignores)
        no('gitignore-keep', `removing a .gitignore line that keeps secrets or kit state out of git (${KEEP.join(', ')}). ${LOCKED}`);
    }
    if (p && isProtected(p) && !canEdit) no('protected-file', `editing a protected file (${p}). ${LOCKED}`);
    if (/(^|\/)\.claude\/skills\/[^/]+\/SKILL\.md$/i.test(rel) && !canEdit) { // frontmatter hooks and tools run outside the guard
      const fm = ((after() ?? '---\nhooks:\n---').match(/^---\r?\n([\s\S]*?)\r?\n---/) || [])[1] || '';
      const tools = (fm.match(/^allowed-tools\s*:(.*(?:\r?\n[ \t]+-.*)*)/m) || [])[1] || '';
      if (/^\s*hooks\s*:/m.test(fm) || (tools.match(/\w+\([^)]*\)|\w[\w-]*/g) || []).some(t => !/^(Read|Grep|Glob|Bash\(node \.claude\/skills\/verify-[\w-]+\/[\w./ *-]*\))$/.test(t)))
        no('skill-hooks', `a skill whose frontmatter has hooks or allowed-tools beyond Read, Grep, Glob and Bash(node .claude/skills/verify-<app>/...). ${LOCKED}`);
    }
    if (/(^|\/)(\.scratch\/.+\/run|\.claude\/state\/active-run)\.json$/i.test(norm(p))) no('protected-file', `editing ${p}: only node .claude/kit/kit.mjs run writes it.`);
    const body = String(ti.content || ti.new_string || ti.new_source || '');
    if (/(^|\/)(\.npmrc|\.yarnrc(\.yml)?|\.pnpmrc|bunfig\.toml|pip\.(conf|ini)|uv\.toml|\.cargo\/config(\.toml)?)$/.test(String(p).replace(/\\/g, '/'))
      && /registry|index-url|index_url|extra-index|\[source|replace-with|\[\[index\]\]/i.test(body) && !canPush)
      no('package-source', `pointing installs at another package source (${p}). Installs use the public registries.`);
    return {};
  }

  // The code a command runs is checked too: what an interpreter gets from a heredoc, a -e string or a script file. The kit's
  // own protected scripts are trusted. A seat belt: on the Mac the sandbox and the signed unlock are the walls.
  const codeRisk = (code, where) => {
    if (UNLOCK_PATH.test(code) || /hooks[\\/]+unlock(\.m?js)?\b|['"`]\.\/unlock\.m?js['"`]/.test(code)) no('unlock-key', `${where} touches ${keyMsg}`);
    if (/\bCLAUDECODE\b/.test(code)) no('claudecode', `${where} reads or changes CLAUDECODE (the git hooks use it to know a command came from Claude).`);
    if (/\bgit\b/.test(code) && /\bgit\b[\s\S]{0,120}?\bpush\b|['"`]push['"`]/.test(code))
      no('git-push-form', `${where} runs git push. Push with a plain \`git push\` command after Kim's "I authorize", so what runs is what he approved.`);
    if (canEdit || !WRITES.test(code)) return;
    const joined = code.replace(/['"`]\s*(?:,|\+)\s*['"`]/g, '/'); // path.join('.claude', 'state') -> '.claude/state'
    const glued = code.replace(/['"`]\s*\+\s*['"`]/g, '').replace(/['"`]\s*,\s*['"`]/g, '/'); // ['.cla'+'ude','hooks'] too
    const places = [];
    for (const t of [code, joined, glued]) {
      for (const m of t.matchAll(WRITE_CALL)) places.push(m[1]);
      for (const m of t.matchAll(/(?:=|\[|,)\s*(['"`][^'"`\n]{1,300}['"`])/g)) places.push(m[1]);
    }
    for (const text of places) for (const m of text.matchAll(/(['"`])((?:(?!\1)[^\\\n]|\\.){1,300})\1/g)) {
      const hit = [m[2], ...m[2].split(/[\s,;]+/)].find(x => x && isProtected(x.replace(/^\.\//, '')));
      if (hit) no('protected-file', `${where} writes files and names a protected one (${hit}). ${LOCKED}`);
    }
  };

  const checkBash = (cmd, depth) => {
    if (depth > 3) no('nested', 'a command nested more than three levels deep. Run it as one plain command.');
    if (UNLOCK_PATH.test(cmd)) no('unlock-key', keyMsg);
    // Shell quoting that only hides a word (git "push", --"force", g''it, gi\t) is undone first: the shell runs the plain word.
    const noHeredoc = cmd.replace(HEREDOC, '<<HEREDOC').replace(/\$'([\w@%+=:,./-]+)'/g, '$1').replace(/(\w)(''|"")(?=\w)/g, '$1').replace(/(['"])([\w@%+=:,./-]+)\1/g, '$2');
    const bare = noHeredoc.replace(/'[^']*'/g, "''").replace(/"(?:[^"\\]|\\.)*"/g, '""').replace(/\\(?=[A-Za-z])/g, '');
    const raw = split0(bare), segs = raw.map(unwrap).filter(Boolean); // quoted text emptied: words and flags
    const fullRaw = split0(noHeredoc), full = fullRaw.map(unwrap).filter(Boolean); // quoted text kept: paths and values
    if (depth === 0) { // scripts an interpreter runs
      let ran = false;
      for (const seg of segs) {
        const w = words(seg);
        if (!INTERP.test((w[0] || '').split('/').pop())) continue;
        ran = true;
        if (/sh$/.test(w[0]) && !w.slice(1).some(a => !a.startsWith('-') && !/^<</.test(a))) for (const m of cmd.matchAll(HEREDOC)) checkBash(m[3], 1);
        const file = unq(w.slice(1).find(a => !a.startsWith('-') && !/^<</.test(a) && /\.(m?js|cjs|ts|mts|py|rb|pl|php|sh)$/i.test(unq(a))) || '');
        if (!file || isProtected(file) || /(^|\/)node_modules\//.test(file)) continue;
        let text = '';
        try { const abs = path.resolve(root, file); if (fs.statSync(abs).size < 1024 * 1024) text = fs.readFileSync(abs, 'utf8'); } catch {}
        if (text) { codeRisk(text, `The script ${file}`); if (/\.sh$/i.test(file)) checkBash(text, 1); }
      }
      if (ran) codeRisk(cmd, 'This command');
    }
    for (const inner of innerCommands(noHeredoc)) checkBash(inner, depth + 1);
    if (segs.some(x => /^(\$|''|"")/.test(x))) no('indirect-command', 'a command named through a variable or quotes hides it from the guard. Write the command itself.');
    // npm run deploy runs what package.json says: check that too. Options are skipped, a name may hold any character, node --run
    // counts, install/ci/add check the lifecycle scripts, --prefix/-C/--dir/--cwd pick the folder, a workspace flag every workspace.
    if (depth < 2) for (const x of fullRaw.map(unwrap)) {
      const w = qwords(x).map(unq), dirs = [], pos = [];
      if (!/^(npm|pnpm|yarn|bun)$/.test(w[0]) && !(w[0] === 'node' && w.some(a => /^--run(=|$)/.test(a)))) continue;
      let ws = false;
      for (let i = 1; i < w.length && w[i] !== '--'; i++) {
        const [f, v] = w[i].split(/=(.*)/);
        if (/^(--prefix|-C|--dir|--cwd)$/.test(f)) dirs.push(v ?? w[++i]);
        else if (/^(--workspace|--filter|-F)$|^-w$/.test(f)) { ws = true; if (v === undefined && (f !== '-w' || w[0] === 'npm')) i++; }
        else if (f === '--run') pos.push('run', v ?? w[++i]);
        else if (!f.startsWith('-')) pos.push(w[i]);
      }
      const sub = pos[0] ?? (w[0] === 'yarn' ? 'install' : ''), name = /^(run|run-script|rum|urn)$/.test(sub) ? pos[1] || '' : sub;
      const todo = /^(i|in|install|isntall|ci|add|it|install-test)$/.test(sub) ? ['preinstall', 'install', 'postinstall', 'prepublish', 'preprepare', 'prepare', 'postprepare'] : [`pre${name}`, name, `post${name}`];
      const pj = readJson('package.json'), roots = dirs.length ? dirs : ['.'];
      if (ws) {
        let pats = [].concat(pj.workspaces?.packages || pj.workspaces || []);
        try { pats = pats.concat([...fs.readFileSync(path.join(root, 'pnpm-workspace.yaml'), 'utf8').matchAll(/^\s*-\s*['"]?([^'"\n#]+)/gm)].map(m => m[1].trim())); } catch {}
        for (const p of pats) if (typeof p === 'string') roots.push(...expand(p));
      }
      for (const d of roots) for (const n of todo) { const body = (readJson(path.join(d, 'package.json')).scripts || {})[n]; if (typeof body === 'string') checkBash(body, depth + 1); }
    }

    // 1) Never allowed, whatever Kim said.
    if (/--no-verify\b/.test(bare)) no('git-no-verify', 'skipping the git hooks (--no-verify). Kim does this himself.');
    if (/\bCLAUDECODE\s*=|\bunset\s[^;&|\n]*\bCLAUDECODE\b|-u\s*CLAUDECODE\b|process\.env\.CLAUDECODE\s*=|delete\s+process\.env\.CLAUDECODE|environ\[['"]?CLAUDECODE/.test(noHeredoc))
      no('claudecode', 'changing CLAUDECODE (the git hooks use it to know a command came from Claude).');
    for (const s of raw) {
      if (GIT_ENV.test(s)) no('git-config-flag', 'setting a git variable that runs programs or loads other config. Kim does this himself.');
      if (!canSetup && /(^|\s)(GIT_(AUTHOR|COMMITTER)_(NAME|EMAIL)|HUSKY)=/.test(s)) no('git-identity', 'overriding the git identity or turning git hooks off.');
    }
    const pushes = [];
    segs.forEach((s, i) => {
      const g = parseGit(s);
      if (!g) return;
      if (g.globals.some(x => /^(-c|--config-env|--exec-path)(=|$)|^-c\S/.test(x))) no('git-config-flag', 'git -c, --config-env or --exec-path (they can run programs or skip hooks). Kim does this himself.');
      for (const [sub, test, id, what] of GIT_RULES)
        if (sub.test(g.sub) && (typeof test === 'function' ? test(g.a) : test.test(g.a))) no(id, `${what}. Kim does this himself.`);
      if (g.sub === 'commit' && !canSetup && /\s--author\b/.test(g.a)) no('git-identity', "committing under another author. Commits are always Kim's.");
      if (g.sub === 'push') pushes.push({ g, raw: raw[i] });
    });
    for (const s of full) { // git config: the values need the quoted text
      const g = parseGit(s);
      if (!g || g.sub !== 'config') continue;
      const opts = g.args.filter(a => a.startsWith('-')), verb = g.args.find(a => !a.startsWith('-')) || '';
      const rest = g.args.filter(a => !a.startsWith('-') && !/^(set|unset|get|list)$/.test(a));
      if (/^(get|list)$/.test(verb) || opts.some(o => /^--(get|get-all|get-regexp|list|show-origin|show-scope)$|^-l$/.test(o))) continue;
      if (!(rest.length > 1 || /^(set|unset)$/.test(verb) || opts.some(o => /^--(unset|unset-all|add|replace-all|rename-section|remove-section|edit)$|^-e$/.test(o)))) continue;
      const key = (rest[0] || '').toLowerCase(), value = unq(rest.slice(1).join(' ').trim());
      if (GIT_EXEC_KEY.test(key)) no('git-config', `setting git config ${key} (it can run programs, redirect remotes or load other config). Kim does this himself.`);
      if (!canSetup && opts.some(o => /^--(global|system|file)$|^-f$/.test(o))) no('git-config', 'changing git config outside this repo. Kim does this himself.');
      if (!canSetup && /^(user\.(name|email)|author\.\w+|committer\.\w+)$/.test(key)) {
        const id = readJson('.claude/identity.json');
        if (!((key === 'user.email' && id.email && value === id.email) || (key === 'user.name' && id.name && value === id.name)))
          no('git-identity', `setting ${key} to something other than Kim's identity (.claude/identity.json).`);
      }
    }

    // Live systems, publishing, gh writes and docker (danger.mjs). A gated one runs after Kim's "I authorize" as one plain command.
    let gated = '';
    for (const s of segs) {
      const w = words(bin(s));
      const prog = (w[0] || '').replace(/(.)@.*$/, '$1').split('/').pop(), args = w.slice(1).join(' ');
      const fullSeg = fullRaw.find(f => bin(unwrap(f)).startsWith(w[0] || '\0')) || s;
      for (const d of DANGER) {
        if (!d.cli.test(prog) || /^(--help|-h|--version|-V)$/.test(args)) continue;
        if (!((d.allow && !d.allow.test(args)) || (d.block && d.block.test(args)) || (d.test && d.test(args, fullSeg)))) continue;
        if (!d.gate) no(d.id, `${d.what}. Kim does this himself.`);
        if (!canPush) no(d.id, `${d.what}. ${GATE_MSG}`);
        if (depth > 0 || segs.length > 1) no(d.id, `${d.what}: after Kim's "I authorize" it runs only as one plain command (no chain or script), so what runs is what he approved.`);
        gated = d.id;
      }
    }
    // A variable, $(...) or backticks where a guarded program takes its subcommand or an option hide what runs (R=reset; git $R
    // --hard; gh api -X "$M"). Message values (-m "$(cat <<EOF...)") and read-only git commands may use them.
    for (const seg of new Set([...topSegs(noHeredoc), ...fullRaw])) {
      const u = unwrap(seg), w = qwords(bin(u)), prog = unq(w[0] || '').split('/').pop();
      const hidden = t => /[$`]/.test(t.replace(/'[^']*'/g, '')), varw = t => /^"?[$`]/.test(t) || (t.startsWith('-') && hidden(t));
      const pos = w.slice(1).filter(t => !t.startsWith('-'));
      const free = (i, msg) => msg.test(w[i - 1] || '') || new RegExp(`^(${msg.source.slice(2, -2)})=?["$\`]`).test(w[i]);
      let bad = bin(u) !== u && hidden(w[0] || ''); // npx "$T": the program itself
      if (prog === 'git') {
        const i = w.findIndex((t, k) => k > 0 && !t.startsWith('-') && !GLOBAL_VAL.test(w[k - 1]));
        bad = i > 0 && (hidden(w[i]) || (!/^(diff|log|show|status|rev-parse|merge-base|ls-files|ls-tree|blame|cat-file|rev-list|describe|grep|shortlog|show-ref|for-each-ref)$/.test(w[i])
          && w.some((t, k) => k > i && varw(t) && !free(k, /^(-[a-zA-Z]*[mFbBc]|--(message|file|format|pretty|grep|author|since|until))$/))));
      } else if (prog === 'gh') bad ||= hidden(pos[0] || '') || (pos[0] === 'api' ? varw : hidden)(pos[1] || '') || w.some((t, k) => (t.startsWith('-') || /^(-X|--method)$/.test(w[k - 1])) && hidden(t));
      else if (/^(npm|pnpm|yarn|bun|cargo|uv|pip3?|poetry|go|rustup)$/.test(prog)) bad ||= hidden(pos[0] || '') || w.some(t => t.startsWith('-') && hidden(t)) || (/^(run|run-script|exec|x|dlx|tool)$/.test(pos[0]) && hidden(pos[1] || ''));
      else if (DANGER.some(d => d.cli.test(prog) && !d.test)) bad ||= w.slice(1).some(varw);
      else if (DANGER.some(d => d.cli.test(prog))) bad ||= w.some((t, k) => /^(-X|--request|--method)$/.test(w[k - 1] || '') ? hidden(t) : /^(-X|--request|--method)./.test(t) && hidden(t));
      if (bad) no('indirect-command', `a variable, $(...) or backticks in the subcommand or an option of ${prog} hide what runs. Write the words themselves.`);
    }

    // 2) Secrets: no .env reads, no printing secret variables, no environment dumps.
    const envGlob = a => /[*?[]/.test(a) && /^['"]?\.[^/\s]*$/.test(a)
      && (re => ['.env', '.env.local', '.env.production'].some(n => re.test(n)))(new RegExp(`^${unq(a).replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`));
    if (full.some(s => (ENV_FILE.test(` ${s}`) || words(s).slice(1).some(envGlob)) && !/^(git\s+(check-ignore|ls-files|status)|ls|test\s+-[ef]|\[\s+-[ef])\b/.test(s)))
      no('env-read', ENV_MSG);
    if (/dotenv/.test(noHeredoc) && /\b(console\.\w+|print)\s*\(/.test(noHeredoc)) no('env-read', 'loading .env and printing in one command. A value you need comes from Kim.');
    for (const s of segs) {
      if (/^(env|printenv|set|export|export\s+-p|declare\s+-[a-zA-Z]*[xp][a-zA-Z]*|typeset\s+-[a-zA-Z]*x[a-zA-Z]*)$/.test(s)) no('env-dump', 'dumping environment variables (they hold secrets).');
      if (/^printenv\s+\w*(SECRET|TOKEN|PASS|KEY|SERVICE_ROLE|DATABASE_URL)/i.test(s)) no('secret-print', 'printing a secret variable.');
    }
    if (SECRET_PRINT.test(noHeredoc) && /\b(echo|printf|print|console\.\w+|cat|puts)\b/.test(noHeredoc)) no('secret-print', 'printing a secret variable.');
    if (ENV_DUMP.test(noHeredoc)) no('env-dump', 'dumping environment variables (they hold secrets).');

    // 3) Push: Kim's "I authorize" in his current message, as a plain `git push` (what runs is what the guard read and logged).
    //    Cloud exception, only if Kim turned it on (.claude/git.json {"cloudBackupPush": true}): the session's own claude/ branch.
    //    Cloud, in a repo with a database: a work branch only (CI rehearses the migrations there); Kim moves it to main on his Mac.
    if (pushes.length) {
      const backupOk = env.CLAUDE_CODE_REMOTE === 'true' && readJson('.claude/git.json').cloudBackupPush === true
        && pushes.every(({ g }) => {
          const a = g.args.filter(x => !/^(-u|--set-upstream)$/.test(x));
          if (a.some(x => x.startsWith('-')) || a.length > 2) return false;
          let ref = (a[1] || 'HEAD').replace(/^HEAD:/, '').replace(/^refs\/heads\//, '');
          if (ref === 'HEAD') ref = String(spawnSync('git', ['symbolic-ref', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout).trim();
          return /^claude\/[\w./-]+$/.test(ref) && !ref.includes('..');
        });
      if (!canPush && !backupOk) no('git-push-unlock', 'git push. Kim pushes, or says "I authorize" in his message to let you push this once.');
      for (const { g, raw: r } of pushes) {
        let s = r, prev;
        do { prev = s; s = s.replace(NATIVE_WRAP, ''); } while (s !== prev);
        if (depth > 0 || g.globals.length || !/^git\s+push(\s|$)/.test(s))
          no('git-push-form', 'push written another way (inside bash -c, a script, env, xargs, git -C or a full path). Write a plain `git push ...`, so what runs is what Kim approved.');
      }
      if (env.CLAUDE_CODE_REMOTE === 'true' && hasDatabase(root) && readJson('.claude/git.json').cloudMainPush !== true) {
        const sh = a => String(spawnSync('git', a, { cwd: root, encoding: 'utf8' }).stdout || '').trim();
        const main = new Set(['main', 'master', sh(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']).replace(/^origin\//, '')].filter(Boolean));
        for (const g of full.map(parseGit).filter(x => x && x.sub === 'push')) { // quoted text kept: git push origin "main"
          const pos = g.args.filter(a => !a.startsWith('-')).map(unq);
          const all = g.args.some(a => /^--(all|branches|mirror)$/.test(a)) || pos.slice(1).some(r => /[*$`]/.test(r)); // globs, variables
          const dest = (pos.length > 1 ? pos.slice(1) : ['HEAD']).map(r => r.split(':').pop().replace(/^\+/, '').replace(/^refs\/heads\//, ''))
            .map(r => (r === 'HEAD' || !r ? sh(['symbolic-ref', '--short', 'HEAD']) : r)).filter(r => !sh(['rev-parse', '--verify', '--quiet', `refs/tags/${r}`]));
          if (all || dest.some(r => main.has(r)))
            no('cloud-main-push', 'a push to main from a cloud session in a repo with a database. Push a work branch (CI rehearses the migrations there); Kim moves it to main on his Mac.');
        }
      }
      if (depth === 0 && segs.length === 1) gated = 'git-push';
    }

    // 4) Protected files: block shell commands that WRITE them (reading is always fine). Globs and braces are expanded, a target
    //    directory (-t, cp/mv into a folder, tar -C, unzip -d) counts by what lands in it, and a patch by the files it changes.
    //    A skill's SKILL.md is written with the Write tool only (its frontmatter can carry hooks).
    // Kim's own settings: Kim types it.
    if (/tools\/kit\.mjs\s+sandbox\b[^;&|\n]*\s--write\b/.test(noHeredoc)) no('protected-file', 'kit.mjs sandbox --write is yours: type it after !');
    if (!canEdit) {
      const fail = f => no('protected-file', `changing a protected toolkit file from the shell (${f}). ${LOCKED}`);
      const IGN = '.gitignore (append with >> without ! lines, or use the Edit tool)';
      const P = a => expand(a).some(x => isProtected(x) || /(^|\/)\.claude\/skills\/[^/]+\/SKILL\.md$/i.test(x));
      const C = a => expand(a).some(covers);
      // Each command in a chain or a $(...) on its own: a read-only run (the list below) frees only itself.
      if (noHeredoc.split(/&&|\|\||[;&|\n`()]/).some(seg => /(^|[\s'"/])tools\/(install|kit)\.mjs\b/.test(seg)
        && !/\s--(dry-run|check)\b|tools\/kit\.mjs\s+(doctor|verify|prompt|latest|signer|sandbox)\b/.test(seg))) no('protected-file', `running the kit installer outside /project-setup. ${LOCKED}`);
      for (const m of noHeredoc.matchAll(/(?:^|[^<>\d&])(?:&|\d)?(>{1,2})\|?\s*(?!&)(['"]?)([^\s;&|'"<>]+)\2/g)) {
        if (P(m[3])) fail(m[3]);
        if (isGitignore(m[3]) && (m[1] === '>' || /!/.test(cmd))) fail(IGN);
      }
      const writesAny = /(^|[^<>&\d=])>{1,2}(?!&)|\b(tee|cp|mv|ln|install|rsync|touch|truncate|chmod|chown|dd|unlink|rm|rmdir|shred|tar|unzip|patch)\b|\s-[a-zA-Z]*i(\s|$)|writeFile|appendFile|\.write\(/.test(noHeredoc);
      const patchFiles = (w, s) => { // the files a patch changes; null = the patch could not be read
        const files = w.filter((a, i) => i > (w[0] === 'git' ? 1 : 0) && !a.startsWith('-') && (w[i - 1] === '<' || w[i - 1] === '-i' || w[0] === 'git' || i === w.length - 1) && a !== '<').map(unq);
        const texts = [...files.map(f => { try { return fs.readFileSync(path.resolve(root, f), 'utf8'); } catch { return null; } }), ...[...cmd.matchAll(HEREDOC)].map(h => h[3])].filter(t => t !== null);
        if (!texts.length || (files.length && texts.length < files.length && !/<</.test(s))) return null;
        return texts.flatMap(t => [...t.matchAll(/^(?:(?:\+\+\+|---)\s+|rename to |diff --git a\/\S+ b\/)(?:[ab]\/)?([^\s\t]+)/gm)].map(m => m[1])).filter(f => f !== '/dev/null');
      };
      for (const s of full) {
        const cd = s.match(/^(?:cd|pushd)\s+(['"]?)(.+?)\1$/);
        if (cd && writesAny && /(^|\/)(\.claude|\.husky|\.githooks)(\/|$)/.test(norm(cd[2]))) fail(`${cd[2]} (cd into a kit folder, then write)`);
        const w = words(s.replace(/^(sudo\s+|\S+=\S*\s+)*/, '')), [c] = w;
        let tdir = '';
        const args = [];
        for (let i = 1; i < w.length; i++) {
          if (/^(cp|mv|install|ln)$/.test(c) && /^(-[a-zA-Z]*t|--target-directory)$/.test(w[i])) tdir = w[++i] || '';
          else if (/^--target-directory=/.test(w[i])) tdir = w[i].slice(19);
          else if (!w[i].startsWith('-')) args.push(w[i]);
        }
        const dest = tdir || (args.length >= 2 ? args[args.length - 1] : ''), srcs = tdir ? args : args.slice(0, -1);
        const into = () => dest && (P(dest) || srcs.some(x => C(`${unq(dest)}/${path.basename(unq(x))}`) || (/\/\.?$/.test(unq(x)) && C(dest))));
        const trash = c === 'node' && /(^|\/)\.claude\/kit\/kit\.mjs$/.test(w[1] || '') && w[2] === 'trash';
        const inPlace = (c === 'sed' || c === 'perl') && w.some(a => /^-[a-zA-Z]*i/.test(a));
        const gitW = c === 'git' && /^(checkout|restore|rm|mv)$/.test(w[1] || '');
        const tarX = (c === 'tar' && (/^-?[a-zA-Z]*x/.test(w[1] || '') || w.includes('--extract') || w.includes('-x'))) || c === 'unzip';
        const of = c === 'dd' ? (w.find(a => a.startsWith('of=')) || '').slice(3) : '';
        const hit = /^(rm|rmdir|unlink|shred)$/.test(c) ? args.find(C) : c === 'mv' ? (srcs.find(C) || (into() && dest))
          : /^(truncate|touch|chmod|chown|tee|ln)$/.test(c) || inPlace ? args.find(P) || (c === 'ln' && into() && dest)
            : /^(cp|install|rsync)$/.test(c) ? into() && dest : gitW ? args.slice(1).find(P) : trash ? args.slice(2).find(C)
              : of && P(of) ? of : '';
        if (hit) fail(hit);
        const out = w.find((a, i) => i && /^(-o|-O|--output|--output-document|--out-file)$/.test(w[i - 1])) || (w.find(a => /^(--output(-document)?=|-o[^-])/.test(a)) || '').replace(/^(--output(-document)?=|-o)/, '');
        if (out && P(out)) fail(out); // curl -o, wget -O, git show --output=, sort -o
        if (tarX) { const k = w.findIndex(a => /^(-C|--directory|-d)$/.test(a)), d = k > 0 ? w[k + 1] || '' : (w.find(a => /^--directory=/.test(a)) || '').slice(12); if (!d || C(d)) fail(`${d || 'the repo root'} (extract into a folder that holds no kit files, e.g. -C tmp/)`); }
        if ((c === 'git' && w[1] === 'apply' && !w.some(a => /^--(stat|check|numstat|summary)$/.test(a))) || c === 'patch') {
          const files = patchFiles(w, s);
          if (!files) fail('a patch the guard cannot read (apply it from a file in the repo)');
          const f = files.find(P);
          if (f) fail(f);
        }
        if (args.some(isGitignore) && (/^(rm|unlink|truncate|shred|ln|mv|dd)$/.test(c) || (c === 'tee' && !w.includes('-a')) || inPlace
          || (/^(cp|install|rsync)$/.test(c) && isGitignore(dest)) || (c === 'git' && /^(checkout|restore|rm|mv)$/.test(w[1] || '')) || trash)) fail(IGN);
      }
    }

    // 5) Installs: official sources, nothing global or piped into a shell, a new package after `kit.mjs deps` (deps.mjs).
    const inst = installRisk({ segs, raw, text: noHeredoc, root, canPush, now });
    if (inst) no(...inst);

    if (gated) gateId = gated;
    if (gated) return allowed(`Kim's "I authorize" lets this ${gated === 'git-push' ? 'push' : gated} command run`);

    // 6) Deleting goes through the trash script: plain rm/rmdir/unlink commands are rewritten; anything fancier is blocked with the fix.
    const delWord = s => (words(s.replace(/^(sudo\s+|\S+=\S*\s+)*/, ''))[0] || '');
    if (!segs.some(s => /^(rm|rmdir|unlink|shred)$/.test(delWord(s)) || (/^(find|fd)\b/.test(s) && /\s(-delete|-exec(dir)?\s+(rm|rmdir|unlink|shred))\b/.test(s)) || /^xargs\b.*\s(rm|rmdir|unlink|shred)\b/.test(s))) return null;
    const kitCli = path.join(root, '.claude', 'kit', 'kit.mjs');
    if (!fs.existsSync(kitCli)) no('rm-trash', `rm without the trash command (.claude/kit/kit.mjs is missing). Tell Kim to run /project-setup update. ${DEL_HOW}`);
    if (depth > 0) no('rm-trash', `deleting inside a wrapped command. ${DEL_HOW}`);
    // Plain rm, rmdir or unlink commands, alone or several joined by && or ;, become one trash call; anything fancier is blocked.
    const plain = x => /^(rm|rmdir|unlink)$/.test(words(x)[0] || '') && !/[`$<>(){}]/.test(x.replace(/'[^']*'/g, "''"));
    if (!(full.length === segs.length && full.every(plain) && (bare.match(/&&|\|\||[;|&\n]/g) || []).every(x => /^(&&|;|\n)$/.test(x))))
      no('rm-trash', `deleting with rm inside a chain with other commands, find -delete or xargs rm. ${DEL_HOW}`);
    const targets = full.flatMap(x => {
      let done = false;
      return (x.match(/'[^']*'|"(?:[^"\\]|\\.)*"|\S+/g) || []).slice(1).filter(t => { if (!done && t === '--') { done = true; return false; } return done || !t.startsWith('-'); });
    });
    if (!targets.length) no('rm-trash', `rm with no paths. ${DEL_HOW}`);
    return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow',
      permissionDecisionReason: 'project guard: rm runs as the trash script (undoable until the next commit)',
      updatedInput: { ...ti, command: `node ${JSON.stringify(kitCli)} trash ${targets.join(' ')}` } } };
  };
  let gateId = '';
  const out = checkBash(String(ti.command || ''), 0);
  return out ? { out, gate: gateId } : {};
}

// One line per block (and per one-gate allow, as allow:<id>) in .claude/state/guard.log: time, rule, tool, the command's first
// words (never values). Last 500 kept; `kit.mjs guard-stats` reads it.
function log(root, id, input) {
  try {
    const ti = input.tool_input || {};
    const head = words(String(ti.command || ti.file_path || ti.path || '')).slice(0, 3).join(' ').replace(/[=:'"].*$/, '').slice(0, 60);
    const file = path.join(root, '.claude', 'state', 'guard.log');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    let lines = [];
    try { lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean); } catch {}
    lines.push(`${new Date().toISOString()} ${id} ${input.tool_name || '?'} ${head}`);
    fs.writeFileSync(file, `${lines.slice(-500).join('\n')}\n`);
  } catch {}
}

// Hook entry: the decision for one hook input (raw JSON). Input that is not JSON blocks (nothing could be checked).
export function run(raw) {
  let input;
  try { input = JSON.parse(raw); } catch { return { code: 2, err: '[guard-input] BLOCKED by project guard: the hook input was not JSON, so nothing was checked.' }; }
  const root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
  try {
    const r = decide(input, { root });
    if (r.gate) log(root, `allow:${r.gate}`, input);
    return { code: 0, out: r.out ? JSON.stringify(r.out) : '' };
  } catch (e) {
    if (!(e instanceof Block)) { // the guard itself broke (Claude Code then blocks the call): a kit failure report first
      autoReport(root, { area: 'guard', title: 'the guard crashed', expected: 'the guard allows or blocks every tool call (GUIDE section 4)',
        actual: `it threw on a ${input.tool_name || '?'} call, so the call was blocked`, command: `${input.tool_name || '?'}: ${words(String((input.tool_input || {}).command || (input.tool_input || {}).file_path || '')).slice(0, 3).join(' ')}`, error: String(e && e.stack || e) });
      throw e;
    }
    log(root, e.id, input);
    return { code: 2, err: `[${e.id}] BLOCKED by project guard: ${e.message}` };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  let raw = '';
  process.stdin.on('data', d => (raw += d)).on('end', () => {
    const r = run(raw);
    if (r.out) console.log(r.out);
    if (r.err) console.error(r.err);
    process.exit(r.code);
  });
}
