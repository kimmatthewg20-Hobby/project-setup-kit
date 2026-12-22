// Floor guard (project-setup v5.3; after Addy Osmani's constraint-driven development). Catches the cheap roads to green
// in the change itself: a silenced checker, a test made easier, a weakened config, unfinished work.
//   node .claude/kit/kit.mjs floor <commit-msg-file>   .husky/commit-msg, after commit-identity: checks the staged diff, blocks
//   node .claude/kit/kit.mjs floor --worktree          check.mjs: checks uncommitted changes (tracked and new files), reports only
// A finding that is right on purpose (a library bug, generated code) passes with one line in the commit message:
//   Floor-exception: <rule> <path> - <reason>
// Allowed exceptions are printed loudly, stay in git history, and show up in /deliver's end report and the daily report.
// Exit 0 = clean (or every finding has an exception), 1 = floor violation, 2 = could not run (never read as clean).
// Regex-shallow on purpose: it catches the shortcuts agents take, not a person hiding a change.
// Rules per stack live in stacks.mjs (FLOOR); this file walks the diff and applies them.
import { readFileSync, existsSync } from 'node:fs';
import { exit, git as runGit, repoRoot, parseArgs, isTestFile, KIT_PREFIXES } from '../lib.mjs';
import { FLOOR, CODE_FILE } from '../stacks.mjs';

export async function main(argv) {
  const args = parseArgs(argv);
  const worktree = args.has('--worktree');
  const msgFile = args._[0];
  const bail = msg => { console.error(`floor-guard: ${msg}`); exit(2); };
  const git = (a, { diffExit = false } = {}) => runGit(a, { okCodes: diffExit ? [0, 1] : [0] });
  const top = repoRoot();
  if (!top) bail('not inside a git work tree');
  process.chdir(top);

  let diff;
  if (worktree) {
    const hasHead = git(['rev-parse', '--verify', '-q', 'HEAD']) !== null;
    diff = git(['diff', '-M', '--unified=0', '--no-color', '--no-ext-diff', ...(hasHead ? ['HEAD'] : ['--cached']), '--']);
    if (diff === null) bail('could not read the uncommitted changes');
    const untracked = git(['ls-files', '--others', '--exclude-standard']);
    if (untracked === null) bail('could not list new files');
    for (const f of untracked.split('\n').filter(Boolean)) {
      const d = git(['diff', '--no-index', '--unified=0', '--no-color', '/dev/null', f], { diffExit: true });
      if (d === null) bail(`could not read new file ${f}`);
      diff += `\n${d}`;
    }
  } else {
    if (!msgFile) bail('usage: floor-guard <commit-msg-file> | --worktree');
    diff = git(['diff', '--cached', '-M', '--unified=0', '--no-color', '--no-ext-diff', '--']);
    if (diff === null) bail('could not read the staged changes');
  }

  // Walk the diff. `---`/`+++` are headers only between a file's `diff` line and its first hunk.
  const added = [], removed = [], deleted = new Set(), files = new Set();
  const pathOf = s => s.replace(/^"|"$/g, '').replace(/^[ab]\//, '');
  let file = '', oldFile = '', inHeader = false;
  for (const line of diff.split('\n')) {
    if (line.startsWith('diff ')) { inHeader = true; continue; }
    if (line.startsWith('@@')) { inHeader = false; continue; }
    if (inHeader) {
      if (line.startsWith('--- ')) oldFile = pathOf(line.slice(4));
      else if (line.startsWith('+++ ')) {
        const n = pathOf(line.slice(4));
        file = n === '/dev/null' ? oldFile : n;
        if (n === '/dev/null') deleted.add(file);
        files.add(file);
      }
      continue;
    }
    if (line.startsWith('+')) added.push({ file, text: line.slice(1) });
    else if (line.startsWith('-')) removed.push({ file, text: line.slice(1) });
  }

  // Kit files (KIT_PREFIXES, all under .claude/) are skipped: the guard protects them, and the setup commit must pass.
  const SKIP = /(^|\/)(\.claude|\.scratch|\.trash|docs|node_modules|target)\/|\.(md|mdx|txt|lock|snap)$|(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|Cargo\.lock|go\.sum|CHANGELOG[^/]*)$|(^|\/)\.(husky|githooks)\//;
  const kitFile = f => KIT_PREFIXES.some(p => f.startsWith(p));
  const isTest = f => isTestFile(f);
  const scope = f => f === '.claude/kit.json' || (!kitFile(f) && !SKIP.test(f) && (CODE_FILE.test(f) || FLOOR.config.test(f)));

  const findings = [];
  const flag = (rule, f, text) => findings.push({ rule, file: f, text: String(text).trim().slice(0, 120) });

  const { silence: SILENCE, easier: EASIER, stub: STUB, loose: LOOSE } = FLOOR;

  const byFile = new Map();
  for (const a of added) if (scope(a.file)) (byFile.get(a.file) || byFile.set(a.file, []).get(a.file)).push(a.text);
  for (const [f, lines] of byFile) {
    const config = FLOOR.config.test(f);
    lines.forEach((t, i) => {
      if (!config && SILENCE.test(t)) flag('silenced-checker', f, t);
      if (!config && EASIER.test(t)) flag('test-made-easier', f, t);
      if (!config && STUB.test(t)) flag('unfinished-work', f, t);
      if (!config && /catch\s*(\([^)]*\))?\s*\{\s*$/.test(t) && /^\s*\}/.test(lines[i + 1] || '')) flag('unfinished-work', f, `${t.trim()} } (empty catch)`);
      if (config && LOOSE.test(t)) flag('config-loosened', f, t);
    });
  }
  for (const f of deleted) if (scope(f) && isTest(f)) flag('test-deleted', f, 'test file deleted (a rename is fine)');
  const ASSERT = /\b(expect|assert\w*)!?\s*\(|\.should\b|\bt\.(is|deepEqual|true|false|throws|Error|Errorf|Fatal|Fatalf)\(|\b(assert|require)\.\w+\(|^\s*assert\s+[^=(]|\bdebug_assert\w*!\(/gm;
  const count = list => list.reduce((n, l) => n + (l.text.match(ASSERT) || []).length, 0);
  for (const f of files) {
    if (deleted.has(f) || !scope(f) || !isTest(f)) continue;
    const lost = count(removed.filter(r => r.file === f)) - count(added.filter(a => a.file === f));
    if (lost > 0) flag('assertion-removed', f, `${lost} fewer assertion(s) in a test that stays`);
  }

  const exceptions = [];
  if (!worktree && existsSync(msgFile))
    for (const l of readFileSync(msgFile, 'utf8').split('\n')) {
      const m = l.match(/^Floor-exception:\s*([\w-]+)\s+(\S+)\s+-\s+(.{10,})$/i);
      if (m) exceptions.push({ rule: m[1].toLowerCase(), file: m[2], reason: m[3].trim() });
    }
  const excused = f => exceptions.find(e => e.rule === f.rule && e.file === f.file);
  const open = findings.filter(f => !excused(f));
  for (const f of findings.filter(excused)) console.error(`floor-guard: EXCEPTION [${f.rule}] ${f.file} - ${excused(f).reason}`);
  if (!open.length) { if (!findings.length && worktree) console.log('floor-guard: clean'); exit(0); }
  console.error(`floor-guard: ${open.length} floor finding(s) - each lowers the bar:`);
  for (const f of open) console.error(`  [${f.rule}] ${f.file}: ${f.text}`);
  console.error(worktree
    ? 'Fix the code (type it, test it, handle the error), or, if one is right on purpose, give the commit message a line\n  Floor-exception: <rule> <path> - <reason>'
    : 'Commit refused. Fix the code, or add one line per finding that is right on purpose to the commit message:\n  Floor-exception: <rule> <path> - <reason (10+ characters)>');
  exit(1);
  return 0;
}
