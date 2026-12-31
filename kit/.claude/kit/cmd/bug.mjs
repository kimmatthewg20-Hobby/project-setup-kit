// Kit failure reports: when something the kit promises does not work, one Markdown file per failure, local only.
//   node .claude/kit/kit.mjs bug [draft]   writes the report from the draft (a file in .trash/; default .trash/tmp/kit-bug.md), then deletes it
//   node .claude/kit/kit.mjs bug --list [--days N]   the reports in this repo, newest first
//   node .claude/kit/kit.mjs bug --clear   Kim only: moves them to .trash/kit-reports/ (after he collected them)
// The draft (write it with the Write tool; long text in a file never trips the guard the way a quoted argument can):
//   title: <one line: what failed>
//   area: install | update | hooks | guard | sandbox | push-gate | secrets | checks | ci | db | backup | doctor | kit-cli | other
//   expected: <what the kit says should happen, and where it says it: a file, a GUIDE section, a command's help>
//   actual: <what happened instead>
//   tried: <the fix you tried and what came of it, or none>
//   command:
//   <the exact command, as run>
//   error:
//   <the exact error or the end of the output; everything after this line is the error>
// Reports go to .claude/state/kit-reports/ (git ignores .claude/state/), with the kit version, OS, Node, git and the repo's
// commit added. Secrets are masked. The same failure again (same area, title and first error line) adds a "Seen again" line.
// The kit writes one by itself when its CLI or the guard crashes, smoke fails, or an install or update crashes.
// Collect from every repo: node <KIT>/tools/kit.mjs reports <folder>.
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync, renameSync, rmSync } from 'node:fs';
import { join, relative, basename, resolve, isAbsolute } from 'node:path';
import { createHash } from 'node:crypto';
import { homedir, platform, release, arch } from 'node:os';
import { spawnSync } from 'node:child_process';
import { exit, git, isClaude, parseArgs, readJson, repoRoot, KIT_HOME } from '../lib.mjs';

export const DIR = '.claude/state/kit-reports';
export const DRAFT = '.trash/tmp/kit-bug.md';
export const AREAS = ['install', 'update', 'hooks', 'guard', 'sandbox', 'push-gate', 'secrets', 'checks', 'ci', 'db', 'backup', 'doctor', 'kit-cli', 'other'];
const FIELDS = ['title', 'area', 'expected', 'actual', 'tried', 'command', 'error'];
const SECRET_NAME = /pass(word|wd|phrase)|_pwd\b|secret|token|api[_-]?key|apikey|access[_-]?key|private[_-]?key|credential|authorization|auth[_-]?key|signing[_-]?key|service[_-]?role/i;

// Secrets out of a text: keys and tokens, JWTs, private keys, passwords in URLs, values of secret-named settings, flags and
// environment variables; the home folder becomes ~. Commit hashes and checksums stay (a report needs them).
export function mask(text, { env = process.env, home = homedir() } = {}) {
  let t = String(text ?? '');
  for (const [k, v] of Object.entries(env)) if (SECRET_NAME.test(k) && typeof v === 'string' && v.length >= 8) t = t.split(v).join('[masked]');
  t = t
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, '[masked: private key]')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, '[masked: JWT]')
    .replace(/\b(sk-(ant-|proj-|live-)?[A-Za-z0-9_-]{20,}|(sk|rk|pk)_(live|test)_[A-Za-z0-9]{16,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[0-9A-Z]{16}|sbp_[a-f0-9]{30,}|sb_secret_[A-Za-z0-9_-]{20,}|xox[abpr]-[A-Za-z0-9-]{10,}|AGE-SECRET-KEY-[A-Z0-9-]{20,}|npm_[A-Za-z0-9]{30,}|glpat-[A-Za-z0-9_-]{20,})/g, '[masked]')
    .replace(/\b([a-z][a-z0-9+.-]*:\/\/[^\s:@/]+:)[^\s@/]+@/gi, '$1[masked]@')
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}/g, '$1 [masked]')
    .replace(/(--?[A-Za-z][\w-]*)(=|\s+)(['"]?)([^\s'"]+)\3/g, (m, f, sep, q, v) => (SECRET_NAME.test(f) && !/^\[masked/.test(v) && !/^--?/.test(v) ? `${f}${sep}${q}[masked]${q}` : m))
    .replace(/\b([\w.-]*?)(['"]?\s*[:=]\s*)(['"]?)([^\s'",;]{4,})/g, (m, k, sep, q, v) => (SECRET_NAME.test(k) && !/^\[masked/.test(v) ? `${k}${sep}${q}[masked]` : m));
  if (home && home.length > 1) t = t.split(home).join('~');
  return t;
}

// The draft: "key: value" lines start a field (more lines go on with it); after "error:" everything is the error.
export function parseDraft(text) {
  const out = {};
  let key = null;
  for (const line of String(text).replace(/\r\n/g, '\n').split('\n')) {
    const m = key !== 'error' && line.match(/^(title|area|expected|actual|tried|command|error)\s*:\s?(.*)$/i);
    if (m) { key = m[1].toLowerCase(); out[key] = m[2]; } else if (key) out[key] += `\n${line}`;
  }
  for (const k of Object.keys(out)) out[k] = out[k].replace(/^\n+|\s+$/g, '');
  return out;
}

const run = (cmd, args, cwd) => { try { const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', timeout: 5000 }); return r.status === 0 ? r.stdout.trim() : ''; } catch { return ''; } };
// What the reader needs to place the failure: kit version and whether its files are as shipped, machine, repo commit.
export function facts(root) {
  const manifest = readJson(join(KIT_HOME, 'manifest.json'), {});
  const changed = Object.entries(manifest.files || {}).filter(([rel, sum]) => {
    try { return createHash('sha256').update(readFileSync(join(root, rel))).digest('hex') !== sum; } catch { return true; }
  }).map(([rel]) => rel);
  const sha = (git(['rev-parse', '--short', 'HEAD'], { cwd: root }) || '').trim(), branch = (git(['branch', '--show-current'], { cwd: root }) || '').trim();
  return {
    kit: `v${manifest.version || readJson(join(root, '.claude/kit.json'), {}).version || '?'} · ${changed.length ? `${changed.length} kit file(s) differ from the manifest: ${changed.slice(0, 5).join(', ')}${changed.length > 5 ? ', ...' : ''}` : 'kit files as shipped'}`,
    machine: `${platform()} ${release()} ${arch()} · Node ${process.version} · ${run('git', ['--version'], root).replace(/^git version /, 'git ') || 'git ?'} · ${process.env.CLAUDE_CODE_REMOTE === 'true' ? 'cloud session' : 'local'}`,
    repo: `${basename(root)} · ${branch || 'no branch'} @ ${sha || 'no commit'}`,
  };
}

const clip = (s, max) => (s.length > max ? `${s.slice(0, Math.floor(max * 0.2))}\n... (${s.length - max} characters cut) ...\n${s.slice(-Math.floor(max * 0.8))}` : s);
const fence = s => { const n = Math.max(3, ...[...s.matchAll(/`+/g)].map(m => m[0].length + 1)); return '`'.repeat(n); };
const norm = s => String(s || '').toLowerCase().replace(/[0-9a-f]{7,}/g, '#').replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
const now = () => new Date().toISOString().slice(0, 16) + 'Z';
const HEAD = /^- (id|area|first seen|last seen|times|kit|written by): (.*)$/;

// Every report in a repo: { file (repo-relative), title, id, area, first, last, times, kit }.
export function readReports(root) {
  const dir = join(root, DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(f => f.endsWith('.md')).map(f => {
    let text = '';
    try { text = readFileSync(join(dir, f), 'utf8'); } catch {}
    const r = { file: `${DIR}/${f}`, title: (text.match(/^# Kit failure: (.*)$/m) || [])[1] || f };
    for (const l of text.split('\n')) { const m = l.match(HEAD); if (m && !(m[1] in r)) r[m[1]] = m[2]; }
    r.times = Number(r.times) || 1;
    r.at = Date.parse(String(r['last seen'] || '').replace(/Z$/, ':00Z')) || 0;
    return r;
  }).sort((a, b) => b.at - a.at);
}

// Writes (or adds to) a report; returns { file, again, times }. f: the draft fields; by: 'agent' or 'kit (automatic)'.
export function writeReport(root, f, by = 'agent') {
  const m = s => mask(s);
  const title = m(f.title).split('\n')[0].slice(0, 120), area = AREAS.includes(f.area) ? f.area : 'other';
  const id = createHash('sha256').update(`${area}|${norm(title)}|${norm(String(f.error || '').split('\n').find(l => l.trim()))}`).digest('hex').slice(0, 10);
  const info = facts(root), when = now(), dir = join(root, DIR);
  mkdirSync(dir, { recursive: true });
  if (!existsSync(join(dir, '.gitignore'))) writeFileSync(join(dir, '.gitignore'), '*\n'); // ignored even if the repo's kit block is gone
  const old = readReports(root).find(r => r.id === id);
  const save = (file, text) => { const tmp = `${file}.${process.pid}.tmp`; writeFileSync(tmp, text); renameSync(tmp, file); };
  if (old) {
    const file = join(root, old.file), times = old.times + 1;
    let text = readFileSync(file, 'utf8').replace(/^- last seen: .*$/m, `- last seen: ${when}`).replace(/^- times: .*$/m, `- times: ${times}`);
    const again = `- ${when} · ${info.kit.split(' · ')[0]} · ${info.machine.split(' · ')[0]}${f.tried ? ` · tried: ${m(f.tried).replace(/\s+/g, ' ').slice(0, 300)}` : ''}`;
    if ((text.match(/^- \d{4}-\d\d-\d\dT/gm) || []).length < 20) text = /^## Seen again$/m.test(text) ? `${text.replace(/\n*$/, '\n')}${again}\n` : `${text.replace(/\n*$/, '\n')}\n## Seen again\n${again}\n`;
    save(file, text);
    return { file: old.file, again: true, times };
  }
  const block = (h, s, max = 2000) => { s = clip(m(s || '').trim(), max); return s ? `## ${h}\n${s}\n` : `## ${h}\n(not given)\n`; };
  const code = (h, s, max) => { s = clip(m(s || '').trim(), max); if (!s) return `## ${h}\n(not given)\n`; const fc = fence(s); return `## ${h}\n${fc}\n${s}\n${fc}\n`; };
  const text = [`# Kit failure: ${title || '(no title)'}`, '',
    `- id: ${id}`, `- area: ${area}`, `- first seen: ${when}`, `- last seen: ${when}`, '- times: 1',
    `- kit: ${m(info.kit)}`, `- machine: ${info.machine}`, `- repo: ${m(info.repo)}`, `- written by: ${by}`, '',
    block('What the kit says should happen', f.expected), block('What happened', f.actual), code('Command', f.command, 2000),
    code('Error', f.error, 8000), block('Fix tried', f.tried || 'none')].join('\n');
  const slug = norm(title).replace(/#/g, '').replace(/[^a-z0-9]+/g, '-').slice(0, 40).replace(/^-+|-+$/g, '') || 'failure';
  let name = `${when.slice(0, 10)}-${area}-${slug}.md`;
  for (let n = 2; existsSync(join(dir, name)); n++) name = `${when.slice(0, 10)}-${area}-${slug}-${n}.md`;
  save(join(dir, name), text);
  return { file: `${DIR}/${name}`, again: false, times: 1 };
}

// For the kit's own code when it catches itself failing: never throws, prints one line to stderr.
export function autoReport(root, f) {
  try {
    if (!root || !existsSync(join(root, '.git'))) return null;
    const r = writeReport(root, f, 'kit (automatic)');
    console.error(`kit: wrote a failure report: ${r.file}${r.again ? ` (seen ${r.times} times)` : ''}`);
    return r;
  } catch { return null; }
}

export async function main(argv) {
  const args = parseArgs(argv, { values: ['--days'] });
  const root = repoRoot() || process.cwd();
  if (args.has('--list')) {
    const days = Number(args.values['--days'] || 0), since = days ? Date.now() - days * 86400000 : 0;
    const list = readReports(root).filter(r => r.at >= since);
    console.log(list.length ? list.map(r => `- ${String(r['last seen'] || '').slice(0, 10)} ${String(r.area || 'other').padEnd(9)} x${r.times} ${r.title} (${r.file})`).join('\n')
      : `bug: no kit failure reports${days ? ` in the last ${days} day(s)` : ''} (${DIR}/)`);
    return 0;
  }
  if (args.has('--clear')) {
    if (isClaude()) { console.error('bug --clear is Kim\'s: he clears the reports after collecting them (node <KIT>/tools/kit.mjs reports).'); exit(1); }
    const list = readReports(root), to = join(root, '.trash', 'kit-reports', now().replace(/:/g, '-'));
    if (list.length) mkdirSync(to, { recursive: true });
    for (const r of list) renameSync(join(root, r.file), join(to, basename(r.file)));
    console.log(`bug: ${list.length} report(s) moved to ${relative(root, to).split('\\').join('/')} (gone at the next commit's trash empty)`);
    return 0;
  }
  const draft = args._[0] || DRAFT, path = resolve(root, draft), inTrash = relative(join(root, '.trash'), path);
  if (!inTrash || inTrash.startsWith('..') || isAbsolute(inTrash)) {
    console.error(`bug: the draft must be a file in .trash/ (it is deleted after use), not ${draft}`); exit(2);
  }
  let text;
  try { text = readFileSync(path, 'utf8'); } catch { console.error(`bug: no draft at ${draft}. Write it there first (format: node .claude/kit/kit.mjs bug --help).`); exit(2); }
  const f = parseDraft(text);
  const missing = ['title', 'expected', 'actual'].filter(k => !f[k]);
  if (missing.length) { console.error(`bug: the draft needs ${missing.join(', ')} (format: node .claude/kit/kit.mjs bug --help)`); exit(2); }
  if (f.area && !AREAS.includes(f.area)) { console.error(`bug: area "${f.area}" is not one of ${AREAS.join(', ')}`); exit(2); }
  const r = writeReport(root, f);
  rmSync(path, { force: true });
  console.log(r.again ? `bug: seen before: added to ${r.file} (${r.times} times now)` : `bug: wrote ${r.file}`);
  if (process.env.CLAUDE_CODE_REMOTE === 'true') console.log('bug: cloud session: the report is lost with this session, so put its text in your final message to Kim.');
  return 0;
}
