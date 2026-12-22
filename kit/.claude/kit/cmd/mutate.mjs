// Mutation testing on the lines a change touched: each mutant runs the tests; a survivor is a missing assertion (kill it with a
// test, never by changing the code). The score informs the agent; it is not a gate.
//   node .claude/kit/kit.mjs mutate [--base <ref>] [<file>...]   lines changed since HEAD (+ new files), since the merge base
//                                                                with <ref>, or whole files
//   node .claude/kit/kit.mjs mutate --list | --max N | --engine builtin   plan only | mutant cap (mutation.max) | no Stryker/cargo-mutants
// Engines: Stryker (JS/TS, when installed), cargo-mutants (root Cargo.toml), else the built-in operator swaps (stacks.mjs LANGS)
// tested with `check --only test` or mutation.test. Report: .trash/mutation/report.json. Exit 1 = could not judge, 2 = bad args.
import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { relative, resolve } from 'node:path';
import { exit, readJson, readText, parseArgs, git as runGit, isTestFile, settings } from '../lib.mjs';
import { LANGS } from '../stacks.mjs';

const OUT = '.trash/mutation';
const BACKUP = `${OUT}/active.json`; // the file a mutant changed, so a stopped run can put it back
const git = (a, opts) => runGit(['-c', 'core.quotePath=false', ...a], opts);
const bad = m => { console.log(`mutate: ${m}`); exit(2); };
const tail = s => String(s).trim().split('\n').slice(-12).map(l => `  ${l}`).join('\n');
const toRel = f => relative('.', resolve(f)).split('\\').join('/');
const BIG = { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 };
const BIN = [[' === ', ' !== '], [' !== ', ' === '], [' == ', ' != '], [' != ', ' == '], [' <= ', ' < '], [' >= ', ' > '], [' < ', ' <= '],
  [' > ', ' >= '], [' + ', ' - '], [' - ', ' + '], [' * ', ' / '], [' / ', ' * '], [' += ', ' -= '], [' -= ', ' += ']];
// Never mutated: tests, generated and vendored code, config, dot folders (the kit's own files).
const NOT_CODE = [/(^|\/)(node_modules|dist|build|out|target|vendor|coverage|migrations|reports|docs|\.[^/]+)\//, /(^|\/)(setup|manage)\.py$/, /(^|\/)[^/]*\.config\.[^/]+$/];
const langOf = f => Object.keys(LANGS).find(k => LANGS[k].ext.test(f) && !/\.d\.[mc]?ts$/.test(f));

function restore() {
  const a = readJson(BACKUP);
  if (!a.file || typeof a.content !== 'string') return null;
  writeFileSync(a.file, a.content);
  rmSync(BACKUP, { force: true });
  return a.file;
}

// What changed: Map(file -> [[start, end], ...] 1-based, or null for the whole file).
function changedLines(base) {
  if (git(['rev-parse', '--verify', '--quiet', `${base}^{commit}`]) === null) bad(`--base ${base} is not a commit here (a branch, tag or commit id; for a feature use its start commit)`);
  let d = '';
  try { d = git(['diff', '-U0', '--no-color', '--no-ext-diff', '--merge-base', base], { throws: true }); } catch (e) { bad(`git diff failed: ${String(e.stderr || e.message).trim()}`); }
  const targets = new Map();
  let file = null;
  for (const line of d.split('\n')) {
    if (line.startsWith('+++ ')) { file = line === '+++ /dev/null' ? null : line.slice(6); continue; }
    const h = file && line.match(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/);
    const start = h && Number(h[1]), count = h && (h[2] === undefined ? 1 : Number(h[2]));
    if (count) (targets.get(file) || targets.set(file, []).get(file)).push([start, start + count - 1]); // 0 = lines only removed
  }
  for (const f of (git(['ls-files', '--others', '--exclude-standard']) || '').split('\n').filter(Boolean)) targets.set(f, null);
  return targets;
}

// Code with strings and comments blanked (same length per line), so operators are only found in code.
function maskLines(text, L) {
  const out = []; let cur = ''; let st = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\n') { out.push(cur); cur = ''; if (st?.t === 'str' && !st.triple && st.q !== '`') st = null; continue; }
    if (!st) {
      if (text.startsWith(L.line, i)) { const e = text.indexOf('\n', i); const stop = e < 0 ? text.length : e; cur += ' '.repeat(stop - i); i = stop - 1; continue; }
      if (L.block && text.startsWith(L.block[0], i)) { st = { t: 'block' }; cur += '  '; i++; continue; }
      if (L.quotes.includes(c)) { const triple = L.triple && text.startsWith(c.repeat(3), i); st = { t: 'str', q: c, triple }; cur += triple ? c.repeat(3) : c; if (triple) i += 2; continue; }
      cur += c; continue;
    }
    if (st.t === 'block') { if (text.startsWith(L.block[1], i)) { st = null; cur += '  '; i++; } else cur += ' '; continue; }
    if (c === '\\' && st.q !== L.raw) { cur += ' '; if (text[i + 1] && text[i + 1] !== '\n') { cur += ' '; i++; } continue; }
    if (st.triple ? text.startsWith(st.q.repeat(3), i) : c === st.q) { cur += st.triple ? st.q.repeat(3) : c; if (st.triple) i += 2; st = null; continue; }
    cur += ' ';
  }
  out.push(cur);
  return out;
}

// One built-in mutant per operator found on a changed line: { file, line, col, original, replacement, text (the new line) }.
function mutantsFor(file, inRange) {
  const L = LANGS[langOf(file)];
  const lines = readFileSync(file, 'utf8').split('\n');
  const masked = maskLines(lines.join('\n'), L);
  const ops = [...BIN, ...L.logic].map(([from, to]) => [new RegExp(from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), to]);
  const [t, f] = L.bools;
  ops.push([new RegExp(`\\b${t}\\b`, 'g'), f], [new RegExp(`\\b${f}\\b`, 'g'), t]);
  if (L.bang) ops.push([/(?<![\w!)\]?])!(?=[\w(!])/g, '']);
  if (L.not) ops.push([/(?<!\bis )\bnot (?!in\b)/g, '']);
  const found = [];
  let inTests = false;
  lines.forEach((orig, i) => {
    if (langOf(file) === 'rs' && /^#\[cfg\(test\)\]/.test(orig)) inTests = true; // the test module, by convention at the end
    const m = masked[i] || '';
    if (inTests || !inRange(file, i + 1) || !m.trim() || L.skip.test(orig)) return;
    for (const [re, to] of ops) for (const hit of m.matchAll(re)) {
      const at = hit.index, from = hit[0];
      found.push({ file, line: i + 1, col: at + from.length - from.trimStart().length + 1, original: from.trim() || from, replacement: to.trim() || '(removed)',
        text: orig.slice(0, at) + to + orig.slice(at + from.length) });
    }
  });
  return found;
}

// Stryker (JS/TS): one run over every range, its JSON report read back. Returns false when no test imports the files.
function runStryker(files, targets, results, failures) {
  const args = ['--no-install', 'stryker', 'run', '--mutate', files.map(f => (targets.get(f) ? targets.get(f).map(([s, e]) => `${f}:${s}-${e}`).join(',') : f)).join(','), '--reporters', 'clear-text,json'];
  const hasConfig = ['stryker.config.json', 'stryker.config.mjs', 'stryker.config.js', 'stryker.conf.json', 'stryker.conf.mjs', 'stryker.conf.js', '.stryker.conf.json'].some(existsSync);
  const runner = ['vitest', 'jest', 'mocha'].find(r => existsSync(`node_modules/@stryker-mutator/${r}-runner/package.json`));
  if (!hasConfig && runner) args.push('--testRunner', runner);
  const reportFile = 'reports/mutation/mutation.json';
  rmSync(reportFile, { force: true });
  console.log(`stryker: running${runner && !hasConfig ? ` (${runner} runner)` : ''}...`);
  const r = spawnSync('npx', args, { ...BIG, env: { ...process.env, FORCE_COLOR: '0' } });
  const log = `${r.stdout || ''}${r.stderr || ''}`;
  writeFileSync(`${OUT}/stryker.log`, log);
  const report = readJson(reportFile);
  if (r.status !== 0 && /No tests were (executed|found)/.test(log)) return false;
  if (r.status !== 0 || !report.files) { failures.push(`stryker (exit ${r.status}), log ${OUT}/stryker.log:\n${tail(log)}`); return true; }
  const STATUS = { Killed: 'killed', Timeout: 'timeout', Survived: 'survived', NoCoverage: 'nocoverage', CompileError: 'unviable', RuntimeError: 'unviable' };
  for (const [name, f] of Object.entries(report.files)) {
    const src = (f.source || '').split('\n');
    for (const m of f.mutants || []) {
      if (!STATUS[m.status]) continue;
      const { start, end } = m.location, line = src[start.line - 1] || '';
      const original = start.line === end.line ? line.slice(start.column - 1, end.column - 1) : `${line.slice(start.column - 1)}...`;
      results.push({ engine: 'stryker', file: toRel(name), line: start.line, col: start.column, status: STATUS[m.status], mutator: m.mutatorName, original, replacement: m.replacement ?? '' });
    }
  }
  return true;
}

// cargo-mutants (Rust): the changed lines through --in-diff, whole files through --file.
function runCargo(files, targets, base, results, failures) {
  const common = ['mutants', '--output', OUT, '--no-shuffle', '--colors', 'never'];
  const wholes = files.filter(f => !targets.get(f)), ranged = files.filter(f => targets.get(f));
  const runs = [];
  if (ranged.length) {
    writeFileSync(`${OUT}/changes.diff`, git(['diff', '-U0', '--no-color', '--no-ext-diff', '--merge-base', base, '--', ...ranged]) || '');
    runs.push([...common, '--in-diff', `${OUT}/changes.diff`]);
  }
  if (wholes.length) runs.push([...common, ...wholes.flatMap(f => ['--file', f])]);
  for (const a of runs) {
    console.log('cargo-mutants: running...');
    rmSync(`${OUT}/mutants.out`, { recursive: true, force: true });
    const r = spawnSync('cargo', a, BIG);
    const log = `${r.stdout || ''}${r.stderr || ''}`;
    writeFileSync(`${OUT}/cargo-mutants.log`, log);
    if (![0, 2, 3].includes(r.status)) { failures.push(`cargo-mutants (exit ${r.status}${r.status === 4 ? ': the tests fail before mutating' : ''}), log ${OUT}/cargo-mutants.log:\n${tail(log)}`); continue; }
    for (const [list, status] of [['caught', 'killed'], ['missed', 'survived'], ['timeout', 'timeout'], ['unviable', 'unviable']])
      for (const l of readText(`${OUT}/mutants.out/${list}.txt`).split('\n')) {
        const m = l.match(/^(.+?):(\d+):(\d+): (.*)$/);
        if (m) results.push({ engine: 'cargo-mutants', file: m[1], line: Number(m[2]), col: Number(m[3]), status, mutator: 'cargo-mutants', original: '', replacement: m[4] });
      }
  }
}

// Built-in engine: tests once clean (baseline), then once per mutant, the file restored after each.
async function runBuiltin(plan, cfg, results, failures) {
  const testCmd = cfg.test ? (Array.isArray(cfg.test) ? cfg.test.map(String) : String(cfg.test).trim().split(/\s+/)) : ['node', '.claude/kit/kit.mjs', 'check', '--only', 'test'];
  let current = null;
  const stop = c => { try { process.kill(-c.pid, 'SIGKILL'); } catch { c.kill('SIGKILL'); } };
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { if (current) stop(current); restore(); process.exit(130); });
  const runTests = limitMs => new Promise(done => {
    const t0 = Date.now();
    const child = spawn(testCmd[0], testCmd.slice(1), { detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, FORCE_COLOR: '0', CI: '1' } });
    current = child;
    let out = '', timedOut = false;
    const keep = d => { out = (out + d).slice(-20000); };
    child.stdout.on('data', keep); child.stderr.on('data', keep);
    const timer = limitMs ? setTimeout(() => { timedOut = true; stop(child); }, limitMs) : null;
    const end = (code, text) => { clearTimeout(timer); current = null; done({ code, out: text, ms: Date.now() - t0, timedOut }); };
    child.on('error', e => end(127, `${testCmd[0]}: ${e.message}`));
    child.on('close', code => end(code, out));
  });
  console.log(`builtin: tests before mutating (${testCmd.join(' ')})...`);
  const baseRun = await runTests(0);
  writeFileSync(`${OUT}/baseline.log`, baseRun.out);
  if (baseRun.code !== 0) { failures.push(`builtin: the tests fail before any mutation, so no mutant can be judged. Make them green first. Log ${OUT}/baseline.log:\n${tail(baseRun.out)}`); return; }
  const limit = Math.max(10000, baseRun.ms * 3 + 5000);
  const UNVIABLE = /could not compile|error\[E\d{4}\]|\[build failed\]|\bSyntaxError\b|\bIndentationError\b|error TS\d{4}|Transform failed|Unexpected token/;
  const originals = new Map();
  for (const [n, m] of plan.entries()) {
    if (!originals.has(m.file)) originals.set(m.file, readFileSync(m.file, 'utf8'));
    const original = originals.get(m.file), lines = original.split('\n');
    lines[m.line - 1] = m.text;
    writeFileSync(BACKUP, JSON.stringify({ file: m.file, content: original }));
    writeFileSync(m.file, lines.join('\n'));
    let r;
    try { r = await runTests(limit); } finally { writeFileSync(m.file, original); rmSync(BACKUP, { force: true }); }
    const status = r.timedOut ? 'timeout' : r.code === 0 ? 'survived' : UNVIABLE.test(r.out) ? 'unviable' : 'killed';
    results.push({ engine: 'builtin', file: m.file, line: m.line, col: m.col, status, mutator: 'operator', original: m.original, replacement: m.replacement });
    process.stdout.write(`\r  builtin: ${n + 1}/${plan.length}`);
  }
  process.stdout.write('\n');
}

// Score per file and overall, then every survivor (the agent's to-do list).
function report(results, failures, base) {
  const tally = () => ({ killed: 0, timeout: 0, survived: 0, nocoverage: 0, unviable: 0 });
  const byFile = {}, total = tally();
  for (const r of results) { (byFile[r.file] ||= tally())[r.status]++; total[r.status]++; }
  const score = t => { const caught = t.killed + t.timeout, judged = caught + t.survived + t.nocoverage; return judged ? Math.round((caught / judged) * 1000) / 10 : null; };
  const pct = s => (s == null ? 'n/a' : `${s}%`);
  const alive = results.filter(r => r.status === 'survived' || r.status === 'nocoverage').sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  writeFileSync(`${OUT}/report.json`, `${JSON.stringify({ base, when: new Date().toISOString(), score: score(total), total,
    files: Object.fromEntries(Object.entries(byFile).map(([f, t]) => [f, { ...t, score: score(t) }])), mutants: results }, null, 2)}\n`);
  for (const [f, t] of Object.entries(byFile).sort()) console.log(`  ${pct(score(t)).padStart(6)}  ${f} (${t.killed + t.timeout} caught, ${t.survived} survived${t.nocoverage ? `, ${t.nocoverage} no coverage` : ''}${t.unviable ? `, ${t.unviable} unviable` : ''})`);
  for (const r of alive) console.log(`${r.status === 'survived' ? 'SURVIVED' : 'NOCOVER '} ${r.file}:${r.line}:${r.col} ${r.original ? `\`${r.original}\` -> ` : ''}\`${r.replacement}\`${r.mutator !== 'operator' ? ` (${r.mutator})` : ''}`);
  for (const f of failures) console.log(`FAIL ${f}`);
  console.log(`mutate: score ${pct(score(total))} · ${total.killed + total.timeout} caught · ${total.survived} survived · ${total.nocoverage} no coverage · ${total.unviable} unviable · report ${OUT}/report.json`);
  if (alive.length) console.log('mutate: kill each survivor with a test that fails on it (never by changing the code); an equivalent mutant (same behavior) is named with its reason instead.');
}

export async function main(argv) {
  const args = parseArgs(argv, { values: ['--base', '--max', '--engine'] });
  const cfg = settings('mutate').value.mutation;
  const max = Number(args.values['--max'] ?? cfg.max), engine = args.values['--engine'];
  if (!Number.isInteger(max) || max < 1) bad('--max takes a whole number above 0');
  if (engine && !['builtin', 'auto'].includes(engine)) bad('--engine takes builtin or auto');
  const left = restore();
  if (left) console.log(`mutate: restored ${left} from an interrupted run`);

  const base = args._.length ? null : args.values['--base'] || 'HEAD';
  const targets = base ? changedLines(base) : new Map(args._.map(f => { if (!existsSync(toRel(f))) bad(`no such file: ${f}`); return [toRel(f), null]; }));
  const excluded = f => isTestFile(f, { inline: false }) || NOT_CODE.some(re => re.test(f)) || (cfg.exclude || []).some(p => f === p || f.startsWith(p.endsWith('/') ? p : `${p}/`));
  for (const f of [...targets.keys()]) if (!existsSync(f) || !langOf(f) || excluded(f)) targets.delete(f);
  const where = base ? `lines changed since ${base === 'HEAD' ? 'HEAD (uncommitted)' : `the merge base with ${base}`}` : 'whole files';
  if (!targets.size) { console.log(`mutate: nothing to mutate (${where}: no source lines in a language it knows; tests and config are skipped)`); return 0; }

  const hasStryker = existsSync('node_modules/@stryker-mutator/core/package.json');
  const hasCargoMutants = () => existsSync('Cargo.toml') && spawnSync('cargo', ['mutants', '--version'], { stdio: 'ignore' }).status === 0;
  const groups = { stryker: [], cargo: [], builtin: [] };
  for (const f of targets.keys()) {
    const lang = langOf(f);
    groups[engine !== 'builtin' && lang === 'js' && hasStryker ? 'stryker' : engine !== 'builtin' && lang === 'rs' && hasCargoMutants() ? 'cargo' : 'builtin'].push(f);
  }
  const rangeText = f => (targets.get(f) ? targets.get(f).map(([s, e]) => (s === e ? `${s}` : `${s}-${e}`)).join(',') : 'all');
  const inRange = (f, n) => !targets.get(f) || targets.get(f).some(([s, e]) => n >= s && n <= e);
  console.log(`mutate: ${where} · ${targets.size} file(s)`);
  for (const [eng, files] of Object.entries(groups)) for (const f of files) console.log(`  ${eng.padEnd(8)} ${f} (lines ${rangeText(f)})`);

  // The built-in mutants: the cap spread over the files round robin, so one big file cannot use it all.
  const planFor = files => {
    const perFile = files.map(f => mutantsFor(f, inRange)), plan = [];
    for (let k = 0; plan.length < max && perFile.some(l => l.length > k); k++) for (const l of perFile) if (l[k] && plan.length < max) plan.push(l[k]);
    const planned = perFile.reduce((n, l) => n + l.length, 0);
    if (files.length) console.log(`  builtin: ${plan.length} mutant(s)${planned > plan.length ? ` (${planned - plan.length} more over the cap of ${max}: --max)` : ''}`);
    return plan;
  };
  if (args.has('--list')) {
    for (const m of planFor(groups.builtin)) console.log(`    ${m.file}:${m.line}:${m.col} ${m.original} -> ${m.replacement}`);
    return 0;
  }

  mkdirSync(OUT, { recursive: true });
  const results = [], failures = [];
  if (groups.stryker.length && !runStryker(groups.stryker, targets, results, failures)) {
    console.log('stryker: no test imports these files; the built-in engine runs them instead'); // so each mutant shows
    groups.builtin.push(...groups.stryker);
  }
  if (groups.cargo.length) runCargo(groups.cargo, targets, base, results, failures);
  const plan = planFor(groups.builtin);
  if (plan.length) await runBuiltin(plan, cfg, results, failures);
  report(results, failures, base);
  return failures.length ? 1 : 0;
}
