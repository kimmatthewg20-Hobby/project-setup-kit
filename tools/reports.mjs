// Collects the kit failure reports (kit.mjs bug) from every repo under the folders given, so they come back to the kit in one go.
// Run from the KIT folder; reads only (except --clear):
//   node <KIT>/tools/kit.mjs reports [folder...] [--days N]     one line per report, grouped by repo (default folder: here)
//   node <KIT>/tools/kit.mjs reports [folder...] --full [--out <file>]   every report's whole text, masked again; --out writes it to a file
//   node <KIT>/tools/kit.mjs reports [folder...] --clear        Kim only: each repo's reports to its .trash/kit-reports/
// A folder is a repo, or holds repos up to 4 levels down (node_modules, .git and hidden folders are skipped).
// Exit 0 with reports or none, 2 = could not run.
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SRC = resolve(fileURLToPath(new URL('../kit', import.meta.url)));
const bug = await import(pathToFileURL(join(SRC, '.claude/kit/cmd/bug.mjs')).href);
const { isClaude } = await import(pathToFileURL(join(SRC, '.claude/kit/lib.mjs')).href);
const MAX_DIRS = 20000;

// Repos under a folder that hold reports: [path]. limit counts folders read (a huge drive stops early, said in the output).
export function findRepos(folder, limit = { left: MAX_DIRS }) {
  const found = [];
  const walk = (dir, depth) => {
    if (limit.left-- <= 0) return;
    if (existsSync(join(dir, bug.DIR))) found.push(dir);
    if (depth >= 4) return;
    let entries = [];
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) if (e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules') walk(join(dir, e.name), depth + 1);
  };
  walk(resolve(folder), 0);
  return found;
}

export async function main(argv) {
  const flags = new Set(argv.filter(a => a.startsWith('--')));
  const outAt = argv.indexOf('--out'), daysAt = argv.indexOf('--days');
  const out = outAt >= 0 ? argv[outAt + 1] : null, days = daysAt >= 0 ? Number(argv[daysAt + 1]) : 0;
  if ((outAt >= 0 && !out) || (daysAt >= 0 && !(days > 0))) { console.error('reports: --out takes a file, --days a number above 0'); return 2; }
  const folders = argv.filter((a, i) => !a.startsWith('--') && !(outAt >= 0 && i === outAt + 1) && !(daysAt >= 0 && i === daysAt + 1));
  for (const f of folders) if (!existsSync(f)) { console.error(`reports: no folder ${f}`); return 2; }
  const limit = { left: MAX_DIRS };
  const repos = [...new Set((folders.length ? folders : ['.']).flatMap(f => findRepos(f, limit)))];
  const since = days ? Date.now() - days * 86400000 : 0;
  const all = repos.map(dir => ({ dir, list: bug.readReports(dir).filter(r => r.at >= since) })).filter(r => r.list.length);
  const count = all.reduce((n, r) => n + r.list.length, 0);

  if (flags.has('--clear')) {
    if (isClaude()) { console.error('reports --clear is Kim\'s: run it in your own terminal after collecting the reports.'); return 1; }
    for (const { dir } of all) {
      const r = spawnSync(process.execPath, ['.claude/kit/kit.mjs', 'bug', '--clear'], { cwd: dir, encoding: 'utf8' });
      console.log(`${dir}: ${(r.stdout || r.stderr).trim()}`);
    }
    return 0;
  }
  const head = `reports: ${count} kit failure report(s) in ${all.length} repo(s)${days ? ` from the last ${days} day(s)` : ''}`
    + `${limit.left <= 0 ? ` (stopped after ${MAX_DIRS} folders: name a smaller folder)` : ''}`;
  if (flags.has('--full') || out) {
    const text = [`# Kit failure reports (${new Date().toISOString().slice(0, 16)}Z)`, '', head, '',
      ...all.flatMap(({ dir, list }) => list.map(r => `<!-- repo: ${bug.mask(dir)} -->\n${bug.mask(readFileSync(join(dir, r.file), 'utf8')).trim()}\n`))].join('\n');
    if (out) { writeFileSync(out, `${text}\n`); console.log(`${head}\nreports: wrote ${out}`); } else console.log(text);
    return 0;
  }
  console.log(head);
  for (const { dir, list } of all) {
    console.log(`\n${bug.mask(dir)}`);
    for (const r of list) console.log(`  - ${String(r['last seen'] || '').slice(0, 10)} ${String(r.area || 'other').padEnd(9)} x${r.times} ${r.title} [${r.kit ? r.kit.split(' · ')[0] : '?'}]`);
  }
  if (count) console.log('\nAll texts in one file: add --full --out ~/kit-reports.md');
  return 0;
}
