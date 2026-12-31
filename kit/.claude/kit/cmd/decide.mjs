// The decision log: one line for each choice Claude makes on its own, so Kim can read the next morning what was picked and why.
//   node .claude/kit/kit.mjs decide "<choice>" --why "<reason>" [--evidence "<what it rests on>"]
//       appends to <run folder>/decisions.md during a /deliver run (.claude/state/active-run.json), else .claude/memory/decisions.md
//   node .claude/kit/kit.mjs decide --list [--days N]   the lines of the last N days (default 1), oldest first, with their file
// A choice is a pick between ways to do it (a library, a schema shape, a default, skipping something), not every step.
import { appendFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { exit, parseArgs, readJson, readText, repoRoot } from '../lib.mjs';

const MEMORY = '.claude/memory/decisions.md';
const LINE = /^- (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z) · (.*)$/;
const clean = t => String(t || '').replace(/\s+/g, ' ').replace(/·/g, '-').trim();

// Where this decision goes: the active run's folder, else the repo's memory.
export function logFile(root) {
  const folder = readJson(join(root, '.claude/state/active-run.json'), {}).folder;
  return folder && existsSync(join(root, folder, 'run.json')) ? join(folder, 'decisions.md') : MEMORY;
}

// Every decision line in the repo (memory and every .scratch/ folder) at or after `since`: { at, text, file }.
export function readDecisions(root, since = 0) {
  const files = [MEMORY];
  const walk = d => { for (const e of existsSync(join(root, d)) ? readdirSync(join(root, d), { withFileTypes: true }) : []) {
    if (e.isDirectory()) walk(join(d, e.name)); else if (e.name === 'decisions.md') files.push(join(d, e.name));
  } };
  walk('.scratch');
  return files.flatMap(f => readText(join(root, f)).split('\n').map(l => l.match(LINE)).filter(Boolean)
    .map(m => ({ at: Date.parse(m[1].replace('Z', ':00Z')), text: m[2], file: f.split('\\').join('/') })))
    .filter(d => d.at >= since).sort((a, b) => a.at - b.at);
}

export async function main(argv) {
  const args = parseArgs(argv, { values: ['--why', '--evidence', '--days'] });
  const root = repoRoot() || process.cwd();
  if (args.has('--list')) {
    const days = Number(args.values['--days'] || 1);
    const list = readDecisions(root, Date.now() - days * 86400000);
    console.log(list.length ? list.map(d => `- ${new Date(d.at).toISOString().slice(0, 16)}Z ${d.text} (${d.file})`).join('\n') : `decide: no decisions logged in the last ${days} day(s)`);
    return 0;
  }
  const choice = clean(args._.join(' ')), why = clean(args.values['--why']);
  if (!choice || !why) { console.error('usage: node .claude/kit/kit.mjs decide "<choice>" --why "<reason>" [--evidence "<what it rests on>"] | --list [--days N]'); exit(2); }
  const evidence = clean(args.values['--evidence']);
  const rel = logFile(root), file = join(root, rel);
  mkdirSync(dirname(file), { recursive: true });
  if (!existsSync(file)) appendFileSync(file, '# Decisions\nOne line per choice made without Kim: when, what, why, and what it rests on. Newest last.\n\n');
  appendFileSync(file, `- ${new Date().toISOString().slice(0, 16)}Z · ${choice} · why: ${why}${evidence ? ` · evidence: ${evidence}` : ''}\n`);
  console.log(`decide: logged in ${relative(root, file).split('\\').join('/')}`);
  return 0;
}
