#!/usr/bin/env node
// PreToolUse guard (project-setup v6.9). Exit 2 = block (stderr goes to Claude). Exit 0 = allow.
// - Never: force push, hard reset, deploys, publishing packages, live database, opening PRs, printing secrets.
// - Push: only when Kim's current message says "I authorize".
// - Protected toolkit files (and REVIEW.md, CLAUDE.md outside Learned rules, kit skills, agents, CI): only with "I authorize"
//   or during a /project-setup run. Unlocks are signed and kept outside the repo (unlock.mjs), so a script cannot fake one.
// - Git identity: may only be set to Kim's own (.claude/identity.json), except during a /project-setup run.
// - Installs: Claude installs what the build needs without asking, from official sources only: never sudo, never a
//   downloaded script piped into a shell (`kit.mjs install-tool` runs the official ones), Homebrew core (plus taps Kim
//   allows), the public registries only, and a NEW package only after `kit.mjs deps` passed it.
// - Deleting: never rm. A plain rm/rmdir/unlink becomes `node .claude/kit/kit.mjs trash` (no approval prompt, undoable until the next commit).
// Wrapped commands (bash -c, eval, env, timeout, xargs, /usr/bin/git, node -e or python -c running a shell) are
// checked inside too, and so is the code an interpreter runs (heredoc, -e string, script file). git's own hooks (push gate,
// identity, secret scan) are the hard locks.
// Reads are never blocked except secrets. The kit repo's test/guard-suite.mjs proves every rule.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import * as unlock from './unlock.mjs';
import { KIT_PREFIXES } from '../kit/lib.mjs';
let raw = '';
process.stdin.on('data', d => (raw += d)).on('end', () => {
  let input = {};
  try { input = JSON.parse(raw); } catch { process.exit(0); }
  const tool = input.tool_name || '';
  const ti = input.tool_input || {};
  const root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
  const block = what => { console.error(`BLOCKED by project guard: ${what}`); process.exit(2); };
  const readJson = f => { try { return JSON.parse(fs.readFileSync(path.join(root, f), 'utf8')); } catch { return {}; } };

  // Unlocks: signed by prompt.mjs (Kim's own messages only) and kept outside the repo (unlock.mjs). A file a command writes
  // unlocks nothing: without the key its signature is wrong.
  const auth = unlock.read(root, String(input.session_id || ''), { allowEnv: true });
  const sameSession = !!auth.session;
  const within = (t, min) => typeof t === 'number' && Date.now() - t < min * 60 * 1000;
  const canPush = sameSession && within(auth.authorizeAt, 30);
  const canSetup = sameSession && within(auth.setupAt, 120);
  const canEditProtected = canPush || canSetup;
  const id = readJson('.claude/identity.json');

  // v6.9: also the rule and review files a run could loosen (CLAUDE.md outside `## Learned rules`, kit skills, agents,
  // tools, the guide, CI, skills-lock.json). A web app's own verify-<app> skill stays writable (the kit skills write it).
  // Case-insensitive: macOS disks are, so review.md is REVIEW.md there.
  // The kit's own folders (KIT_PREFIXES in lib.mjs); skills separately below, since a web app's verify-<app> skill stays open.
  const kitDirs = KIT_PREFIXES.filter(p => p !== '.claude/skills/').map(p => new RegExp(`(^|/)${p.slice(0, -1).replace(/\./g, '\\.')}(/|$)`, 'i'));
  const PROTECTED = [...kitDirs, /(^|\/)\.claude\/settings(\.local)?\.json$/i, /(^|\/)\.claude\/state(\/|$)/i,
    /(^|\/)\.claude\/(identity|git|kit|learned-checks)\.json$/i, /(^|\/)\.husky(\/|$)/i, /(^|\/)\.githooks(\/|$)/i,
    /(^|\/)REVIEW\.md$/i, // review rules: kit-review reads them from the start commit; a run must not loosen them
    /^(\.\/)?CLAUDE\.md$/i, /^(\.\/)?skills-lock\.json$/i,
    /(^|\/)\.claude\/KIT-GUIDE\.md$/i, /(^|\/)\.github\/workflows(\/|$)/i,
    /(^|\/)\.claude\/skills(\/(?!verify-(?!ticket(\/|$))[^/]+)|$)/i, /(^|\/)\.claude\/worktrees\/[^/]+\/(CLAUDE\.md|skills-lock\.json)$/i];
  const rootSlash = path.resolve(root).replace(/\\/g, '/').replace(/\/?$/, '/');
  const norm = p => {
    let s = String(p).replace(/\\/g, '/').replace(/^['"]|['"]$/g, '');
    if (s.toLowerCase().startsWith(rootSlash.toLowerCase())) s = s.slice(rootSlash.length);
    return s;
  };
  const isProtected = p => PROTECTED.some(re => re.test(norm(p)));
  // The unlock key and the signed unlocks (unlock.mjs) are off limits to every tool, reading included.
  const UNLOCK_PATH = /\.config[\\/]+project-setup-kit\b|\bunlock\.key\b|\bKIT_UNLOCK_DIR\b/i;
  const lockedMsg = 'Kim unlocks it with "I authorize" or /project-setup.';
  const ENV_FILE = /(^|[\s'"=:(,\/])\.env(?!\.example\b)(\.[\w*.-]*|\*)?(?=$|[\s'"),;|&])/;
  const isEnvPath = p => /^\.env(?!\.example$)/.test(String(p).replace(/\\/g, '/').split('/').pop());

  if (tool !== 'Bash') {
    const p = ti.file_path || ti.notebook_path || ti.path || '';
    if ([p, ti.glob, ti.pattern].some(x => x && UNLOCK_PATH.test(String(x))))
      block('the kit\'s unlock key or signed unlocks (~/.config/project-setup-kit). Only the prompt hook uses them.');
    if (/^(Read|Grep|Glob|NotebookRead)$/.test(tool)) { // reads: only secrets are off limits
      if ([p, ti.glob, tool === 'Glob' ? ti.pattern : ''].some(x => x && isEnvPath(x)))
        block('reading secrets (.env files). Read .env.example for the names; a value you need comes from Kim (in an unattended run, note it in the run\'s problems.md and carry on with what it does not block).');
      process.exit(0);
    }
    // The file as this edit would leave it (Write, Edit, MultiEdit), or null when that cannot be worked out.
    const after = () => {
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
    // CLAUDE.md: /deliver and /reflect add lines under `## Learned rules`; everything else in it is Kim's (or the kit's).
    if (/^(\.\/)?CLAUDE\.md$/i.test(rel) && !canEditProtected) {
      const outside = t => String(t).replace(/^## Learned rules[^\n]*\n[\s\S]*?(?=^## |(?![\s\S]))/m, '## Learned rules\n');
      let before = null;
      try { before = fs.readFileSync(path.resolve(root, rel), 'utf8'); } catch {}
      const next = after();
      if (before === null || next === null || !/^## Learned rules/m.test(before) || outside(before) !== outside(next))
        block(`changing CLAUDE.md outside its \`## Learned rules\` section (with the Edit tool, one rule line at a time, is allowed). ${lockedMsg}`);
      process.exit(0);
    }
    // .gitignore: free to edit, but the lines that keep secrets and the kit's local state out of git stay.
    if (/^(\.\/)?\.gitignore$/i.test(rel) && !canEditProtected) {
      let before = '';
      try { before = fs.readFileSync(path.resolve(root, rel), 'utf8'); } catch {}
      const next = after();
      const lines = t => new Set(String(t).split(/\r?\n/).map(l => l.trim()));
      const KEEP = ['.env', '.env.*', '.claude/settings.local.json', '.claude/state/', '.trash/'];
      const had = lines(before), now = next === null ? null : lines(next);
      const unignores = now && [...now].some(l => /^!/.test(l) && !had.has(l) && !/^!\.env\.example$/.test(l)
        && /\.env|\.claude|\.trash|\.pem|\.key|identity/i.test(l));
      if (now === null || KEEP.some(l => had.has(l) && !now.has(l)) || unignores)
        block(`removing a .gitignore line that keeps secrets or the kit's local state out of git (${KEEP.join(', ')}). ${lockedMsg}`);
    }
    if (p && isProtected(p) && !canEditProtected) block(`editing a protected file (${p}). ${lockedMsg}`);
    const body = String(ti.content || ti.new_string || ti.new_source || '');
    if (/(^|\/)(\.npmrc|\.yarnrc(\.yml)?|\.pnpmrc|bunfig\.toml|pip\.(conf|ini)|uv\.toml|\.cargo\/config(\.toml)?)$/.test(String(p).replace(/\\/g, '/'))
      && /registry|index-url|index_url|extra-index|\[source|replace-with|\[\[index\]\]/i.test(body) && !canPush)
      block(`pointing installs at another package source (${p}). Installs use the public registries; Kim changes this himself or says "I authorize".`);
    process.exit(0);
  }

  // Commands hidden inside other commands: bash -c '...', eval '...', and the strings a node/python/perl one-liner runs.
  const innerCommands = text => {
    const out = [];
    for (const m of text.matchAll(/\b(?:bash|sh|zsh|dash|ksh|fish)\s+(?:-[a-zA-Z]+\s+)*?-[a-zA-Z]*c[a-zA-Z]*\s+(['"])((?:(?!\1)[^\\]|\\.)*)\1/g)) out.push(m[2]);
    for (const m of text.matchAll(/\beval\s+(['"])((?:(?!\1)[^\\]|\\.)*)\1/g)) out.push(m[2]);
    if (/(child_process|exec(Sync|File|FileSync)?\s*\(|spawn(Sync)?\s*\(|os\.system|subprocess|popen|system\s*\(|\$\(|`)/.test(text))
      for (const m of text.matchAll(/(['"`])((?:(?!\1)[^\\]|\\.)*)\1/g)) if (/\s/.test(m[2])) out.push(m[2]);
    return out;
  };
  // Wrappers that only run the command after them (timeout 60 git push, env git push, /usr/bin/git push, xargs git ...).
  const WRAP = /^(?:\S+=\S*\s+|(?:sudo|doas)(?:\s+-\S+)*\s+|env(?:\s+-[iu0]\S*(?:\s+(?![-\w]+=)[^\s-]\S*)?|\s+-\S+)*\s+(?=\S)|(?:command|builtin|exec|nohup|time|eval|caffeinate|stdbuf|nice|ionice|chronic|unbuffer)(?:\s+-\S+(?:\s+\d+)?)*\s+|timeout(?:\s+-\S+(?:\s+\S+)?)*\s+\S+\s+|watch(?:\s+-\S+(?:\s+\S+)?)*\s+|xargs(?:\s+-\S+(?:\s+\S+)?)*\s+)/;
  const unwrap = seg => {
    let s = seg, prev;
    do { prev = s; s = s.replace(WRAP, '').replace(/^\\/, '').replace(/^(?:\.?\/)?(?:[\w.-]+\/)*(?=[\w.-]+(\s|$))/, m => (m.includes('/') ? '' : m)); } while (s !== prev);
    return s;
  };
  // v6.9: the code a command RUNS is checked too, not only the command line: what an interpreter (node, python, sh...) gets
  // from a heredoc, a -e/-c string or a script file. The kit's own protected scripts are trusted. A heuristic: on Kim's Mac
  // the sandbox and the signed unlock are the walls; this catches a script that writes a lock, pushes, or hides from the gate.
  const INTERP = /^(?:node|nodejs|python[\d.]*|ruby|perl|bun|deno|tsx|ts-node|php|(?:ba|z|da|k)?sh)$/;
  const WRITES = /writeFile|appendFile|rename|rmSync|\brm\(|unlink|copyFile|cpSync|createWriteStream|symlink|truncate|chmod|\.write\(|write_text|write_bytes|shutil\.|os\.(remove|replace|rename|unlink)|open\([^)]*['"][wax]\+?b?['"]|\bmv\b|\bcp\b|\btee\b|>{1,2}/;
  const codeRisk = (code, where) => {
    if (UNLOCK_PATH.test(code)) block(`${where} touches the kit's unlock key (~/.config/project-setup-kit). Only the prompt hook uses it.`);
    if (/\bCLAUDECODE\b/.test(code)) block(`${where} reads or changes CLAUDECODE (the git hooks use it to know a command came from Claude).`);
    if (!canPush && /\bgit\b/.test(code) && /\bgit\b[\s\S]{0,120}?\bpush\b|['"`]push['"`]/.test(code))
      block(`${where} runs git push. Kim pushes, or says "I authorize" in his message to let you push this once.`);
    if (!canEditProtected && WRITES.test(code)) {
      // A protected path in what a write call gets (also built with path.join or +), or put in a variable or a list.
      const joined = code.replace(/['"`]\s*(?:,|\+)\s*['"`]/g, '/'); // path.join('.claude', 'state') -> '.claude/state'
      const CALL = /(?:writeFile|appendFile|rmSync|\brm|unlink|rename|copyFile|cpSync|\bcp|createWriteStream|symlink|truncate|chmod|\bopen|write_text|write_bytes|os\.(?:remove|replace|rename|unlink)|shutil\.\w+|\bPath)(?:Sync)?\s*\(([^;\n]{0,300})/g;
      const places = [];
      for (const t of [code, joined]) {
        for (const m of t.matchAll(CALL)) places.push(m[1]);
        for (const m of t.matchAll(/(?:=|\[|,)\s*(['"`][^'"`\n]{1,300}['"`])/g)) places.push(m[1]);
      }
      for (const text of places) for (const m of text.matchAll(/(['"`])((?:(?!\1)[^\\\n]|\\.){1,300})\1/g)) {
        const hit = [m[2], ...m[2].split(/[\s,;]+/)].find(x => x && isProtected(x.replace(/^\.\//, '')));
        if (hit) block(`${where} writes files and names a protected one (${hit}). ${lockedMsg}`);
      }
    }
  };
  const scriptRisk = cmd => {
    const segs = cmd.replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n\s*\2(?=\s|$)/g, '<<HEREDOC').replace(/'[^']*'/g, "''")
      .replace(/"(?:[^"\\]|\\.)*"/g, '""').split(/\|\||&&|[;|\n`]|\$\(/).map(x => unwrap(x.replace(/^[({\s]+/, '').trim())).filter(Boolean);
    let ran = false;
    for (const seg of segs) {
      const w = seg.split(/\s+/);
      if (!INTERP.test((w[0] || '').split('/').pop())) continue;
      ran = true;
      if (/sh$/.test(w[0].split('/').pop()) && !w.slice(1).some(a => !a.startsWith('-') && !/^<</.test(a))) // sh <<EOF: the body is shell
        for (const m of cmd.matchAll(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n([\s\S]*?)\n\s*\2(?=\s|$)/g)) checkBash(m[3], 1);
      const file = w.slice(1).find(a => !a.startsWith('-') && !/^<</.test(a) && /\.(m?js|cjs|ts|mts|py|rb|pl|php|sh)$/i.test(a.replace(/['"]/g, '')));
      if (!file) continue;
      const f = file.replace(/^['"]|['"]$/g, '');
      if (isProtected(f) || /(^|\/)node_modules\//.test(f)) continue; // the kit's own scripts (locked) and installed packages
      let text = '';
      try { const abs = path.resolve(root, f); if (fs.statSync(abs).size < 1024 * 1024) text = fs.readFileSync(abs, 'utf8'); } catch {}
      if (text) { codeRisk(text, `The script ${f}`); if (/\.sh$/i.test(f)) checkBash(text, 1); }
    }
    if (ran) codeRisk(cmd, 'This command');
  };
  const checkBash = (cmd, depth) => {
  if (depth > 3) block('a command nested more than three levels deep. Run it as one plain command.');
  // Heredoc bodies and quoted strings are text, not commands: drop them before matching command rules.
  if (UNLOCK_PATH.test(cmd)) block('the kit\'s unlock key or signed unlocks (~/.config/project-setup-kit). Only the prompt hook uses them.');
  if (depth === 0) scriptRisk(cmd);
  const noHeredoc = cmd.replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n\s*\2(?=\s|$)/g, '<<HEREDOC');
  for (const inner of innerCommands(noHeredoc)) checkBash(inner, depth + 1);
  const bare = noHeredoc.replace(/'[^']*'/g, "''").replace(/"(?:[^"\\]|\\.)*"/g, '""');
  const split0 = s => s.split(/\|\||&&|[;|\n`]|\$\(/).map(x => x.replace(/^[({\s]+/, '').replace(/[)}\s&]+$/, '').trim()).filter(Boolean);
  const split = s => split0(s).map(unwrap).filter(Boolean);
  const rawSegments = split0(bare);
  const segments = split(bare);
  const words = s => s.split(/\s+/).filter(Boolean);
  const isGit = s => /^(\S+=\S*\s+)*git\b/.test(s);
  const gitSub = s => (words(s.replace(/^(\S+=\S*\s+)*git\s+/, '').replace(/^((-c|-C)\s+\S+\s+|--\S+\s+)*/, ''))[0] || '');

  // 1) Never allowed.
  if (/--no-verify\b/.test(noHeredoc)) block('skipping the git hooks (--no-verify). Kim does this himself.');
  if (!canSetup && /core\.hooks[pP]ath/.test(noHeredoc) && /\bgit\b/.test(noHeredoc)) block('changing where git looks for its hooks. Kim does this himself.');
  if (/\bCLAUDECODE\s*=|\bunset\s[^;&|\n]*\bCLAUDECODE\b|-u\s*CLAUDECODE\b|process\.env\.CLAUDECODE\s*=|delete\s+process\.env\.CLAUDECODE|environ\[['"]CLAUDECODE/.test(noHeredoc))
    block('changing CLAUDECODE (the git hooks use it to know a command came from Claude).');
  if (/\bgit\b[^;&|\n]*(\s-c\s*['"]?alias\.|\bconfig\b[^;&|\n]*\balias\.)/i.test(noHeredoc)) block('defining a git alias (an alias hides the real command from the guard).');
  if (/\b(curl|wget|http|https|xh)\b[^;&|\n]*api\.github\.com[^;&|\n]*\/pulls\b/.test(noHeredoc)) block('opening a pull request through the GitHub API. This workflow has no PRs.');
  for (const s of segments) {
    if (isGit(s) && gitSub(s) === 'push' && /\s(-f|--force|--force-with-lease|--force-if-includes|--mirror|--delete|-d|--prune)\b|\s\+\S+|\s:\S+/.test(s))
      block('force push, mirror or deleting remote branches (never allowed). Kim does this himself.');
    if (isGit(s) && gitSub(s) === 'reset' && /--hard\b/.test(s)) block('git reset --hard. Kim does this himself.');
    if (isGit(s) && gitSub(s) === 'clean' && /\s-\w*f/.test(s)) block('git clean -f. Kim does this himself.');
    if (isGit(s) && gitSub(s) === 'branch' && /\s-D\b/.test(s)) block('git branch -D. Kim does this himself.');
    if (isGit(s) && /^(checkout|restore)$/.test(gitSub(s)) && /\s(--\s+)?\.(\s|$)/.test(s)) block('discarding all changes. Kim does this himself.');
    if (/--no-verify\b/.test(s) || (isGit(s) && gitSub(s) === 'commit' && /\s-[a-zA-Z]*n[a-zA-Z]*(\s|$)/.test(s)))
      block('skipping the git hooks (commit checks). Kim does this himself.');
    if (/^(?:(?:npx|bunx|pnpx)(?:\s+-\S+)*\s+|(?:pnpm|yarn|npm)\s+(?:dlx|exec)\s+)?vercel(@\S*)?\b/.test(s) && /(--prod\b|\bdeploy\b|\bpromote\b|\brollback\b|\b(rm|remove)\b|\benv\s+(add|rm|pull)\b)/.test(s))
      block('Vercel deploys, deletes or env changes. Kim does this himself.');
    if (/^(?:(?:npx|bunx|pnpx)(?:\s+-\S+)*\s+|(?:pnpm|yarn|npm)\s+(?:dlx|exec)\s+)?supabase(@\S*)?\b/.test(s) && /(\bdb\s+push\b|--linked\b|\bprojects\s+delete\b|\bsecrets\s+set\b)/.test(s))
      block('changing the live Supabase project. Kim does this himself.');
    if (/^gh\s+pr\s+(create|merge|ready|reopen|edit)\b/.test(s) || /^gh\s+api\b.*\bpulls\b/.test(s))
      block('opening or merging a pull request. This workflow has no PRs: commit, then push on "I authorize".');
    if (/^rm\s+-\w*r\w*\s+(\/|~\/?|\$HOME\/?)(\s|$)/.test(s)) block('deleting the root or home folder.');
    if (/^(cargo(\s+\+\S+)?\s+(publish|yank|owner)\b(?!.*--dry-run)|(npm|pnpm)\s+(publish|unpublish|deprecate|dist-tag)\b(?!.*--dry-run)|yarn\s+(npm\s+)?publish\b|twine\s+upload\b|(uv|poetry|flit|hatch)\s+publish\b|gh\s+release\s+(create|upload|delete|edit)\b)/.test(s))
      block('publishing a package or a release. Kim does this himself.');
  }

  // 2) Secrets: no .env reads, no printing secret variables, no environment dumps.
  if (split(noHeredoc).some(s => ENV_FILE.test(` ${s}`) && !/^(git\s+(check-ignore|ls-files|status)|ls|test\s+-[ef]|\[\s+-[ef])\b/.test(s)))
    block('touching a secrets file (.env). Use .env.example for the names; a value you need comes from Kim (in an unattended run, note it in the run\'s problems.md and carry on with what it does not block).');
  for (const s of segments) {
    const w = words(s);
    const recursive = (w[0] === 'grep' || w[0] === 'egrep') && w.some(a => /^-[a-zA-Z]*[rR]/.test(a) || a === '--recursive');
    const rgAll = w[0] === 'rg' && w.some(a => /^-[a-zA-Z]*u|^--(no-ignore|hidden)\b/.test(a));
    const paths = w.slice(1).filter(a => !a.startsWith('-'));
    const wide = paths.length < 2 || paths.slice(1).some(a => /^(\.|\.\/|\*|\.\.|~|\$PWD|\/)$/.test(a.replace(/['"]/g, '')));
    if ((recursive || rgAll) && (wide || rgAll) && !/exclude[^\s]*\.env|!\.env|-g\s*['"]?!/.test(s))
      block('a recursive search of the whole repo also reads .env files. Use the Grep tool (it skips gitignored files) or search a folder like src/.');
  }
  if (/\$\{?\w*(SECRET|TOKEN|PASSWORD|PASSWD|SERVICE_ROLE|PRIVATE_KEY|API_KEY)\w*/i.test(noHeredoc) && /\b(echo|printf|print|console\.log|cat)\b/.test(noHeredoc))
    block('printing a secret variable.');
  for (const s of segments) {
    if (/^(env|printenv|export\s+-p|set)$/.test(s)) block('dumping environment variables (they hold secrets).');
    if (/^printenv\s+\w*(SECRET|TOKEN|PASS|KEY|SERVICE_ROLE)/i.test(s)) block('printing a secret variable.');
  }

  // 3) Git identity: Kim is the only author.
  if (!canSetup) {
    for (const s of segments) {
      if (isGit(s) && gitSub(s) === 'commit' && /--author\b/.test(s)) block("committing under another author. Commits are always Kim's.");
      if (isGit(s) && /\s-c\s+(user\.|author\.|committer\.|commit\.gpgsign|core\.hookspath)/i.test(s))
        block('overriding the git identity or hooks for one command.');
    }
    for (const s of rawSegments)
      if (/(^|\s)(GIT_(AUTHOR|COMMITTER)_(NAME|EMAIL)|HUSKY)=/.test(s)) block('overriding the git identity or turning git hooks off.');
    for (const s of split(noHeredoc)) {
      if (!isGit(s) || gitSub(s) !== 'config' || /--(get|get-all|get-regexp|list|show-origin)\b|\s-l\b/.test(s)) continue;
      const m = s.match(/\s(user\.name|user\.email|author\.\w+|committer\.\w+|core\.hookspath)\s+(.+)$/i);
      if (!m) continue;
      const value = m[2].trim().replace(/^(['"])(.*)\1$/, '$2');
      const ok = (/^user\.email$/i.test(m[1]) && id.email && value === id.email) || (/^user\.name$/i.test(m[1]) && id.name && value === id.name);
      if (!ok) block(`setting ${m[1]} to something other than Kim's identity (.claude/identity.json).`);
    }
  }

  // 4) Push needs "I authorize" in Kim's current message. One exception, only if Kim turned it on
  //    (.claude/git.json {"cloudBackupPush": true}): in a cloud session, pushing the session's own claude/... branch
  //    as a backup, so a reclaimed cloud VM never loses work. Never main, never force.
  const pushes = segments.filter(s => isGit(s) && gitSub(s) === 'push');
  if (pushes.length && !canPush) {
    const backupOk = process.env.CLAUDE_CODE_REMOTE === 'true' && readJson('.claude/git.json').cloudBackupPush === true
      && pushes.every(s => {
        const args = words(s.replace(/^(\S+=\S*\s+)*git\s+push\s*/, '')).filter(a => !/^(-u|--set-upstream)$/.test(a));
        if (args.some(a => a.startsWith('-')) || args.length > 2) return false;
        let ref = (args[1] || 'HEAD').replace(/^HEAD:/, '').replace(/^refs\/heads\//, '');
        if (ref === 'HEAD') ref = String(spawnSync('git', ['symbolic-ref', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout).trim();
        return /^claude\/[\w.\/-]+$/.test(ref) && !ref.includes('..');
      });
    if (!backupOk) block('git push. Kim pushes, or says "I authorize" in his message to let you push this once.');
  }

  // 5) Protected files: block shell commands that WRITE them (reading is always fine).
  if (!canEditProtected) {
    // The kit's installer writes every protected file at once (hooks, guard, scripts): only during a setup or update run.
    if (/(^|[\s'"\/])tools\/(install|kit)\.mjs\b/.test(noHeredoc) && !/\s--(dry-run|check)\b/.test(noHeredoc))
      block(`running the kit installer outside /project-setup. ${lockedMsg}`);
    const fail = f => block(`changing a protected toolkit file from the shell (${f}). ${lockedMsg}`);
    for (const m of noHeredoc.matchAll(/(?:^|[^<>\d&])(?:&|\d)?>{1,2}\|?\s*(?!&)(['"]?)([^\s;&|'"<>]+)\1/g)) if (isProtected(m[2])) fail(m[2]);
    const writesAny = /(^|[^<>&\d=])>{1,2}(?!&)|\b(tee|cp|mv|ln|install|rsync|touch|truncate|chmod|chown|dd|unlink|rm|shred)\b|\s-[a-zA-Z]*i(\s|$)|writeFile|appendFile|\.write\(/.test(noHeredoc);
    for (const s of split(noHeredoc)) {
      const m = s.match(/^(?:cd|pushd)\s+(['"]?)(.+?)\1$/);
      const dir = m && m[2].replace(/\\/g, '/').replace(/\/+$/, '');
      if (dir && writesAny && /(^|\/)(\.claude|\.husky|\.githooks)(\/|$)/.test(dir)) fail(`${dir} (cd into a kit folder, then write)`);
    }
    for (const s of split(noHeredoc)) {
      const w = words(s.replace(/^(sudo\s+|\S+=\S*\s+)*/, ''));
      const [c] = w;
      const args = w.slice(1).filter(a => !a.startsWith('-'));
      const hit = list => list.find(isProtected);
      if (/^(rm|unlink|truncate|touch|chmod|chown|shred|tee)$/.test(c) && hit(args)) fail(hit(args));
      if (/^(cp|install|rsync)$/.test(c) && args.length >= 2 && isProtected(args[args.length - 1])) fail(args[args.length - 1]);
      if (c === 'ln' && hit(args)) fail(hit(args));
      if (c === 'mv' && hit(args)) fail(hit(args));
      if ((c === 'sed' || c === 'perl') && w.some(a => /^-[a-zA-Z]*i/.test(a)) && hit(args)) fail(hit(args));
      if (c === 'dd') { const of = w.find(a => a.startsWith('of=')); if (of && isProtected(of.slice(3))) fail(of.slice(3)); }
      if (c === 'git' && /^(checkout|restore|rm|mv|apply)$/.test(w[1] || '') && hit(args.slice(1))) fail(hit(args.slice(1)));
      if (c === 'node' && /(^|\/)\.claude\/kit\/kit\.mjs$/.test(w[1] || '') && w[2] === 'trash' && hit(args.slice(2))) fail(hit(args.slice(2)));
      if (/^(node|python3?|ruby|perl|deno|bun)$/.test(c) && /\s(-e|-c|-p|--eval)\s/.test(` ${s} `)
        && /(writeFile|appendFile|unlink|rmSync|renameSync|copyFile|createWriteStream|open\([^)]*['"][wa]\+?['"]|\.write\()/.test(s)) {
        const target = s.split(/[\s'"`(),]+/).find(isProtected);
        if (target) fail(target);
      }
    }
    // .gitignore: appending lines (>>) is fine; overwriting, editing in place, moving or deleting it is not, and neither is
    // a ! line that would un-ignore something (the Edit tool checks what it changes).
    const isGitignore = p => /^(\.\/)?\.gitignore$/i.test(norm(p));
    for (const m of noHeredoc.matchAll(/(?:^|[^<>\d&])(?:&|\d)?(>{1,2})\|?\s*(?!&)(['"]?)([^\s;&|'"<>]+)\2/g))
      if (isGitignore(m[3]) && (m[1] === '>' || /!/.test(cmd))) fail('.gitignore (append with >> without ! lines, or use the Edit tool)');
    for (const s of split(noHeredoc)) {
      const w = words(s.replace(/^(sudo\s+|\S+=\S*\s+)*/, ''));
      const [c] = w;
      const args = w.slice(1).filter(a => !a.startsWith('-'));
      const g = args.find(isGitignore);
      if (!g) continue;
      if (/^(rm|unlink|truncate|shred|ln|mv|dd)$/.test(c) || (c === 'tee' && !w.includes('-a'))
        || ((c === 'sed' || c === 'perl') && w.some(a => /^-[a-zA-Z]*i/.test(a))) || (/^(cp|install|rsync)$/.test(c) && isGitignore(args[args.length - 1]))
        || (c === 'git' && /^(checkout|restore|rm|mv)$/.test(w[1] || '')) || (c === 'node' && /(^|\/)\.claude\/kit\/kit\.mjs$/.test(w[1] || '') && w[2] === 'trash'))
        fail('.gitignore (append with >> without ! lines, or use the Edit tool)');
    }
  }

  // 7) Installs: what the build needs installs without asking, but only from the official sources, and a new package
  //    only after its safety check (`kit.mjs deps`). "I authorize" in Kim's current message lets one through.
  if (rawSegments.some(s => /^(?:\S+=\S*\s+)*(sudo|doas|pkexec|su)(\s|$)/.test(s)))
    block('sudo (a command that needs Kim\'s password). Kim runs it himself; say what and why in one line.');
  const getter = '\\b(curl|wget|fetch|http|https|xh|iwr|irm|Invoke-WebRequest|Invoke-RestMethod)\\b';
  if (new RegExp(`${getter}[^;&\\n]*\\|\\s*(?:env\\s+(?:\\S+=\\S*\\s+)*)?(?:\\/\\S*\\/)?((ba|z|da|k|fi)?sh|python3?|node|perl|ruby|bun|deno|iex|Invoke-Expression)\\b`, 'i').test(noHeredoc)
    || /\b(?:ba|z|da|k)?sh\b[^;&|\n]*(?:<\(\s*|\$\(\s*|`\s*)(?:curl|wget)\b/.test(noHeredoc)
    || /\b(iex|Invoke-Expression)\b[^\n]*\b(irm|iwr|Invoke-RestMethod|Invoke-WebRequest|curl|wget)\b/i.test(noHeredoc))
    block('running a downloaded script (curl | sh). Official installers: `node .claude/kit/kit.mjs install-tool <rustup|uv|bun|deno>`; anything else through its package manager.');
  const kitCfg = readJson('.claude/kit.json').install || {};
  const taps = new Set(['homebrew/core', 'homebrew/cask', 'supabase/tap', ...(kitCfg.brewTaps || [])].map(t => String(t).toLowerCase()));
  const OTHER_SOURCE = 'pointing installs at another package source. Installs use the public registries (npm, crates.io, PyPI, the Go proxy, Homebrew core); Kim adds another source himself.';
  for (const s of rawSegments)
    if (/(^|\s)(NPM_CONFIG_REGISTRY|npm_config_registry|YARN_NPM_REGISTRY_SERVER|PIP_INDEX_URL|PIP_EXTRA_INDEX_URL|PIP_FIND_LINKS|PIP_TRUSTED_HOST|UV_INDEX_URL|UV_EXTRA_INDEX_URL|UV_INDEX|UV_DEFAULT_INDEX|CARGO_REGISTRIES_\w+|CARGO_REGISTRY_\w+|GOPROXY|GOSUMDB|GONOSUMDB|GONOSUMCHECK|GOINSECURE|GOFLAGS|HOMEBREW_\w*(URL|DOMAIN|TAP)\w*)=/.test(s)) block(OTHER_SOURCE);
  const unq = a => a.replace(/^['"]|['"]$/g, '');
  const VALUE_FLAGS = /^(--registry|--prefix|-w|--workspace|--filter|-F|--features|--tag|-C|--dir|--cwd|--save-prefix|--rename|-p|--package|--manifest-path|--vers|--version|--target|--root|--branch|--rev|--path|-r|--requirement|-c|--constraint|-e|--editable|--python|--index|--index-url|--extra-index-url|-i|-f|--find-links|--trusted-host|--from|--with|--group|-G|--optional|--source|--target-dir|--config|--call|--profile|--bin|--example|--jobs|-j)$/;
  const positional = rest => { const out = [], w = words(rest); for (let i = 0; i < w.length; i++) { const a = w[i]; if (a === '--') continue; if (a.startsWith('-')) { if (!a.includes('=') && VALUE_FLAGS.test(a)) i++; continue; } out.push(unq(a)); } return out; };
  const flagValues = (rest, re) => { const out = [], w = words(rest); for (let i = 0; i < w.length; i++) { const m = w[i].match(re); if (m) out.push(unq(m[2] !== undefined && m[2] !== '' ? m[2] : (w[++i] || ''))); } return out; };
  const LOCAL = /^(\.{1,2}(\/|$)|\/|~|file:|link:|workspace:|portal:)/;
  const npmName = spec => {
    if (/^npm:/.test(spec)) spec = spec.slice(4);
    if (LOCAL.test(spec)) return { local: true };
    if (/^[a-z+]+:|\.(tgz|tar\.gz)$|^[^@\s][^\s]*\/[^\s]*$/i.test(spec)) return { bad: spec };
    return { name: spec.startsWith('@') ? `@${spec.slice(1).split('@')[0]}` : spec.split('@')[0] };
  };
  const pyName = spec => {
    if (LOCAL.test(spec) || /^[\w.-]+\.(whl|tar\.gz|zip)$/.test(spec) && !/:\/\//.test(spec)) return { local: true };
    if (/:\/\/|^git\+|@\s*(https?|git|file):/.test(spec)) return { bad: spec };
    const m = spec.match(/^[A-Za-z0-9][A-Za-z0-9._-]*/);
    return m ? { name: m[0] } : { local: true };
  };
  const installs = []; // { eco, specs: [{name} | {bad} | {local}], runner }
  for (const s of segments) {
    let m;
    if ((m = s.match(/^brew\s+(\S+)(.*)$/))) {
      const sub = m[1], args = positional(m[2]);
      if (/^(upgrade|uninstall|remove|rm|untap|cleanup|autoremove)$/.test(sub)) block(`brew ${sub} changes what is installed on Kim's whole Mac. Kim runs it himself.`);
      if (sub === 'tap' && (args.length > 1 || (args[0] && !taps.has(args[0].toLowerCase()))))
        block(`brew tap ${args.join(' ')}: only Homebrew core and the taps in .claude/kit.json "install": {"brewTaps": [...]} (Kim adds one there).`);
      if (/^(install|reinstall|fetch)$/.test(sub)) for (const a of args) {
        if (/:\/\/|\.rb$/.test(a)) block('brew install from a URL or a formula file. Only Homebrew core and allowed taps.');
        const parts = a.split('/');
        if (parts.length === 3 && !taps.has(parts.slice(0, 2).join('/').toLowerCase()))
          block(`brew install ${a}: a third-party tap. Only Homebrew core and the taps in .claude/kit.json "install": {"brewTaps": [...]}.`);
      }
      continue;
    }
    if (/^(npm|pnpm|yarn|bun|npx|bunx|pnpx)\b/.test(s)) {
      const reg = flagValues(s, /^--registry(=(.*))?$/);
      if (reg.some(r => !/^(https?:\/\/)?registry\.(npmjs\.org|yarnpkg\.com)\/?$/.test(r))) block(OTHER_SOURCE);
      if (/^(npm|pnpm|yarn)\s+config\s+set\s+(\S*registry|@[\w-]+:registry)\b/.test(s)) block(OTHER_SOURCE);
    }
    if (/^(pip3?|python3?\s+-m\s+pip|uv|pipx|poetry|pdm)\b/.test(s) && (/\s(-i|--index-url|--extra-index-url|-f|--find-links|--trusted-host|--index|--default-index)(\s|=)/.test(` ${s} `) || /^(pip3?|python3?\s+-m\s+pip)\s+config\s+set\b/.test(s) || /^poetry\s+source\s+add\b/.test(s)))
      block(OTHER_SOURCE);
    if (/^cargo\b/.test(s) && /\s--(git|registry|index)\b/.test(` ${s}`)) block('cargo install or add from git or another registry. Only crates.io.');
    if (/^(add-apt-repository|apt-key)\b/.test(s) || /^winget\s+source\s+add\b/.test(s)) block(OTHER_SOURCE);
    if ((m = s.match(/^(?:npm\s+(?:i|install|add|in|isntall)|pnpm\s+(?:add|i|install)|yarn\s+(?:global\s+)?add|bun\s+(?:add|i|install))\b(.*)$/)))
      installs.push({ eco: 'npm', specs: positional(m[1]).map(npmName) });
    else if ((m = s.match(/^(?:npx|bunx|pnpx|npm\s+(?:exec|x)|pnpm\s+(?:dlx|exec)|yarn\s+dlx|bun\s+x)\b(.*)$/))) {
      if (/\s--no-install\b|\s--offline\b/.test(` ${m[1]}`) || /^pnpm\s+exec\b/.test(s)) continue;
      const pkgs = []; let first = ''; // npx's own flags come before the command; anything after belongs to the command
      for (let i = 0, w = words(m[1]); i < w.length && !first; i++) {
        const pm = w[i].match(/^(-p|--package)(=(.*))?$/);
        if (pm) pkgs.push(unq(pm[3] !== undefined ? pm[3] : (w[++i] || '')));
        else if (/^(-c|--call)$/.test(w[i])) i++;
        else if (!w[i].startsWith('-')) first = unq(w[i]);
      }
      installs.push({ eco: 'npm', runner: true, specs: (pkgs.length ? pkgs : first ? [first] : []).map(npmName) });
    } else if ((m = s.match(/^cargo(?:\s+\+\S+)?\s+(add|install)\b(.*)$/))) {
      if (m[1] === 'install' && /\s--(path|list)\b/.test(` ${m[2]}`)) continue;
      installs.push({ eco: 'cargo', specs: positional(m[2]).map(a => ({ name: a.split('@')[0] })) });
    } else if ((m = s.match(/^(?:(?:python3?\s+-m\s+)?pip3?\s+install|uv\s+pip\s+install|uv\s+add|uv\s+tool\s+(?:install|run)|pipx\s+(?:install|run)|poetry\s+add|pdm\s+add)\b(.*)$/))) {
      installs.push({ eco: 'pypi', specs: positional(m[1]).map(pyName) });
    } else if ((m = s.match(/^uvx\b(.*)$/))) {
      const from = flagValues(m[1], /^--from(=(.*))?$/), first = positional(m[1])[0];
      installs.push({ eco: 'pypi', specs: (from.length ? from : first ? [first] : []).map(pyName) });
    } else if ((m = s.match(/^go\s+(get|install)\b(.*)$/))) {
      installs.push({ eco: 'go', specs: positional(m[2]).filter(a => !/^(all|\.\.\.)$/.test(a)).map(a => (LOCAL.test(a) || !/^[\w-]+\.[\w.-]+\//.test(a) ? { local: true } : { name: a.split('@')[0] })) });
    }
  }
  if (installs.length) {
    const fileText = f => { try { return fs.readFileSync(path.join(root, f), 'utf8'); } catch { return ''; } };
    const esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pyNorm = x => x.toLowerCase().replace(/[-_.]+/g, '-');
    const pkgJson = readJson('package.json');
    const npmDeps = new Set(['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'].flatMap(k => Object.keys(pkgJson[k] || {})));
    const KNOWN_RUNNERS = new Set('skills playwright @playwright/test husky prettier typescript tsc eslint vercel supabase create-next-app shadcn shadcn-ui lighthouse @lhci/cli tsx vitest jest @biomejs/biome biome lint-staged prisma drizzle-kit wrangler npm-check-updates knip serve http-server turbo create-vite create-tauri-app @tauri-apps/cli tauri pip-audit ruff'.split(' '));
    const okFile = readJson('.claude/state/deps-ok.json');
    const allowPk = new Set((kitCfg.allowPackages || []).map(String));
    const inManifest = (eco, n) => {
      if (eco === 'npm') return npmDeps.has(n);
      if (eco === 'cargo') return ['Cargo.toml', 'src-tauri/Cargo.toml'].some(f => new RegExp(`^\\s*"?${esc(n)}"?\\s*=|\\.${esc(n)}\\]|package\\s*=\\s*"${esc(n)}"`, 'm').test(fileText(f)));
      if (eco === 'pypi') { const t = pyNorm(['pyproject.toml', 'requirements.txt', 'requirements-dev.txt'].map(fileText).join('\n')); return new RegExp(`(^|[\\s"'\\[,])${esc(pyNorm(n))}([\\s"'\\]=<>~!;\\[,@]|$)`, 'm').test(t); }
      if (eco === 'go') return [...fileText('go.mod').matchAll(/^\s*(?:require\s+)?([\w.-]+\.[\w.\/~-]+)\s+v/gm)].some(x => n === x[1] || n.startsWith(`${x[1]}/`));
      return false;
    };
    const checked = (eco, n) => { const e = okFile[`${eco}:${n}`]; return allowPk.has(`${eco}:${n}`) || (e && /^(PASS|WARN)$/.test(e.verdict) && within(e.at, 7 * 24 * 60)); };
    for (const inst of installs) for (const sp of inst.specs) {
      if (sp.local) continue;
      if (sp.bad) block(`installing from a URL, git or a tarball (${sp.bad}). Only the public registry; Kim installs anything else himself.`);
      const n = sp.name;
      if (!n || canPush || inManifest(inst.eco, n) || checked(inst.eco, n)) continue;
      if (inst.runner && (KNOWN_RUNNERS.has(n) || fs.existsSync(path.join(root, 'node_modules', '.bin', n)))) continue;
      block(`installing the new ${inst.eco} package "${n}" before its safety check. Run \`node .claude/kit/kit.mjs deps ${inst.eco} ${n} --why "<what it is for>"\` as its own command first: PASS or WARN lets this install run. FAIL: pick a well-known package (Kim can allow one in .claude/kit.json "install": {"allowPackages": ["${inst.eco}:${n}"]}).`);
    }
  }

  // 6) Deleting goes through the trash script: rm asks Kim for approval (in every mode when a variable is involved)
  //    and cannot be undone. One plain rm/rmdir/unlink is rewritten to the script; anything fancier is blocked with the fix.
  const delWord = s => (words(s.replace(/^(sudo\s+|\S+=\S*\s+)*/, ''))[0] || '');
  const findDelete = s => /^(find|fd)\b/.test(s) && /\s(-delete|-exec(dir)?\s+(rm|rmdir|unlink|shred))\b/.test(s);
  const xargsDelete = s => /^xargs\b.*\s(rm|rmdir|unlink|shred)\b/.test(s);
  if (segments.some(s => /^(rm|rmdir|unlink|shred)$/.test(delWord(s)) || findDelete(s) || xargsDelete(s))) {
    const kitCli = path.join(root, '.claude', 'kit', 'kit.mjs');
    const how = 'Delete with `node .claude/kit/kit.mjs trash <path>...` as its own command (no cd, no variables, no find -delete): '
      + 'gitignored build and test output is deleted at once, anything else goes to .trash/ until the next commit.';
    if (!fs.existsSync(kitCli)) block(`rm without the trash command (.claude/kit/kit.mjs is missing). Tell Kim to run /project-setup update. ${how}`);
    if (depth > 0 || rawSegments.some(s => /^(sudo|doas)\b/.test(s))) block(`deleting inside a wrapped command or with sudo. ${how}`);
    const one = split(noHeredoc);
    const simple = one.length === 1 && segments.length === 1 && /^(rm|rmdir|unlink)$/.test(words(one[0])[0] || '')
      && !/[`$<>(){}]/.test(one[0].replace(/'[^']*'/g, "''"));
    if (!simple) block(`deleting with rm, find -delete or xargs rm. ${how}`);
    const tokens = (one[0].match(/'[^']*'|"(?:[^"\\]|\\.)*"|\S+/g) || []).slice(1);
    let flagsDone = false;
    const targets = tokens.filter(t => { if (!flagsDone && t === '--') { flagsDone = true; return false; } return flagsDone || !t.startsWith('-'); });
    if (!targets.length) block(`rm with no paths. ${how}`);
    const command = `node ${JSON.stringify(kitCli)} trash ${targets.join(' ')}`;
    console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow',
      permissionDecisionReason: 'project guard: rm runs as the trash script (undoable until the next commit)',
      updatedInput: { ...ti, command } } }));
    process.exit(0);
  }
  };
  checkBash(String(ti.command || ''), 0);
  process.exit(0);
});
