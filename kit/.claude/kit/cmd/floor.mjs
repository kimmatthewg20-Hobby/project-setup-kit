// Floor guard: catches the cheap roads to green in the change itself (a silenced checker, a test made easier or deleted,
// fewer assertions, a loosened config, unfinished work). Regex-shallow on purpose: the shortcuts agents take.
//   node .claude/kit/kit.mjs floor <commit-msg-file>   commit-msg hook: the staged diff; blocks
//   node .claude/kit/kit.mjs floor --worktree          check: uncommitted changes and new files; reports only
// A finding that is right on purpose passes with a commit message line   Floor-exception: <rule> <path> - <reason>
// (printed loudly, kept in history, listed in the reports). Exit 1 = floor violation, 2 = could not run. Rules: stacks.mjs FLOOR.
import { readFileSync, existsSync } from 'node:fs';
import { exit, git as runGit, repoRoot, parseArgs, isTestFile, KIT_PREFIXES } from '../lib.mjs';
import { FLOOR, CODE_FILE } from '../stacks.mjs';

const bail = msg => { console.error(`floor-guard: ${msg}`); exit(2); };
const git = (a, okCodes = [0]) => runGit(a, { okCodes });
// Kit files (KIT_PREFIXES, all under .claude/) are skipped: the guard protects them, and the setup commit must pass.
const SKIP = /(^|\/)(\.claude|\.scratch|\.trash|docs|node_modules|target)\/|\.(md|mdx|txt|lock|snap)$|(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|Cargo\.lock|go\.sum|CHANGELOG[^/]*)$|(^|\/)\.(husky|githooks)\//;
const inScope = f => f === '.claude/kit.json' || (!KIT_PREFIXES.some(p => f.startsWith(p)) && !SKIP.test(f) && (CODE_FILE.test(f) || FLOOR.config.test(f)));
const ASSERT = /\b(expect|assert\w*)!?\s*\(|\.should\b|\bt\.(is|deepEqual|true|false|throws|Error|Errorf|Fatal|Fatalf)\(|\b(assert|require)\.\w+\(|^\s*assert\s+[^=(]|\bdebug_assert\w*!\(/gm;

function readDiff(worktree) {
  const opts = ['--unified=0', '--no-color', '--no-ext-diff'];
  if (!worktree) return git(['diff', '--cached', '-M', ...opts, '--']) ?? bail('could not read the staged changes');
  const hasHead = git(['rev-parse', '--verify', '-q', 'HEAD']) !== null;
  let diff = git(['diff', '-M', ...opts, ...(hasHead ? ['HEAD'] : ['--cached']), '--']) ?? bail('could not read the uncommitted changes');
  const untracked = git(['ls-files', '--others', '--exclude-standard']) ?? bail('could not list new files');
  for (const f of untracked.split('\n').filter(Boolean))
    diff += `\n${git(['diff', '--no-index', '--unified=0', '--no-color', '/dev/null', f], [0, 1]) ?? bail(`could not read new file ${f}`)}`;
  return diff;
}

// `---`/`+++` are headers only between a file's `diff` line and its first hunk.
function parseDiff(diff) {
  const added = [], removed = [], deleted = new Set(), files = new Set();
  const pathOf = s => s.replace(/^"|"$/g, '').replace(/^[ab]\//, '');
  let file = '', oldFile = '', inHeader = false;
  for (const line of diff.split('\n')) {
    if (line.startsWith('diff ')) inHeader = true;
    else if (line.startsWith('@@')) inHeader = false;
    else if (inHeader) {
      if (line.startsWith('--- ')) oldFile = pathOf(line.slice(4));
      else if (line.startsWith('+++ ')) {
        const n = pathOf(line.slice(4));
        file = n === '/dev/null' ? oldFile : n;
        if (n === '/dev/null') deleted.add(file);
        files.add(file);
      }
    } else if (line.startsWith('+')) added.push({ file, text: line.slice(1) });
    else if (line.startsWith('-')) removed.push({ file, text: line.slice(1) });
  }
  return { added, removed, deleted, files };
}

function findingsOf({ added, removed, deleted, files }) {
  const findings = [];
  const flag = (rule, file, text) => findings.push({ rule, file, text: String(text).trim().slice(0, 120) });
  const byFile = new Map();
  for (const a of added) if (inScope(a.file)) (byFile.get(a.file) || byFile.set(a.file, []).get(a.file)).push(a.text);
  for (const [f, lines] of byFile) {
    const config = FLOOR.config.test(f);
    lines.forEach((t, i) => {
      if (config) { if (FLOOR.loose.test(t)) flag('config-loosened', f, t); return; }
      if (FLOOR.silence.test(t)) flag('silenced-checker', f, t);
      if (FLOOR.easier.test(t)) flag('test-made-easier', f, t);
      if (FLOOR.stub.test(t)) flag('unfinished-work', f, t);
      if (/catch\s*(\([^)]*\))?\s*\{\s*$/.test(t) && /^\s*\}/.test(lines[i + 1] || '')) flag('unfinished-work', f, `${t.trim()} } (empty catch)`);
    });
  }
  for (const f of deleted) if (inScope(f) && isTestFile(f)) flag('test-deleted', f, 'test file deleted (a rename is fine)');
  const count = list => list.reduce((n, l) => n + (l.text.match(ASSERT) || []).length, 0);
  for (const f of files) {
    if (deleted.has(f) || !inScope(f) || !isTestFile(f)) continue;
    const lost = count(removed.filter(r => r.file === f)) - count(added.filter(a => a.file === f));
    if (lost > 0) flag('assertion-removed', f, `${lost} fewer assertion(s) in a test that stays`);
  }
  return findings;
}

export async function main(argv) {
  const args = parseArgs(argv);
  const worktree = args.has('--worktree'), msgFile = args._[0];
  const top = repoRoot();
  if (!top) bail('not inside a git work tree');
  process.chdir(top);
  if (!worktree && !msgFile) bail('usage: floor-guard <commit-msg-file> | --worktree');
  const findings = findingsOf(parseDiff(readDiff(worktree)));

  const exceptions = !worktree && existsSync(msgFile) ? readFileSync(msgFile, 'utf8').split('\n').map(l => l.match(/^Floor-exception:\s*([\w-]+)\s+(\S+)\s+-\s+(.{10,})$/i))
    .filter(Boolean).map(m => ({ rule: m[1].toLowerCase(), file: m[2], reason: m[3].trim() })) : [];
  const excused = f => exceptions.find(e => e.rule === f.rule && e.file === f.file);
  const open = findings.filter(f => !excused(f));
  for (const f of findings.filter(excused)) console.error(`floor-guard: EXCEPTION [${f.rule}] ${f.file} - ${excused(f).reason}`);
  if (!open.length) { if (!findings.length && worktree) console.log('floor-guard: clean'); return 0; }
  console.error(`floor-guard: ${open.length} floor finding(s) - each lowers the bar:`);
  for (const f of open) console.error(`  [${f.rule}] ${f.file}: ${f.text}`);
  console.error(worktree
    ? 'Fix the code (type it, test it, handle the error), or, if one is right on purpose, give the commit message a line\n  Floor-exception: <rule> <path> - <reason>'
    : 'Commit refused. Fix the code, or add one line per finding that is right on purpose to the commit message:\n  Floor-exception: <rule> <path> - <reason (10+ characters)>');
  return 1;
}
