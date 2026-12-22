// Mutation testing (project-setup v6.3), Matt Pocock's way: mutate only the lines a change touched, run the tests against
// each mutant, and list the ones the tests did not notice (survivors). A survivor is a missing assertion: kill it with a test
// (the mutation-testing skill), never by changing the code. The score is information for the agent, not a gate.
//   node .claude/kit/kit.mjs mutate                  the lines changed since HEAD (one /deliver ticket's uncommitted work) + new untracked files
//   node .claude/kit/kit.mjs mutate --base <ref>     the lines changed since the merge base with <ref> (a feature's start commit, main...)
//   node .claude/kit/kit.mjs mutate <file>...        whole files
//   node .claude/kit/kit.mjs mutate --list           what would be mutated and how, runs nothing
//   node .claude/kit/kit.mjs mutate --max 60         cap on built-in mutants (default .claude/kit.json "mutation".max, else 60)
//   node .claude/kit/kit.mjs mutate --engine builtin use the built-in engine even where Stryker or cargo-mutants is installed
// Engines: Stryker for JS/TS when @stryker-mutator/core is installed (its config, else the vitest/jest runner it finds);
// cargo-mutants for a root Cargo.toml when `cargo mutants` works; the built-in engine for everything else (Python, Go, and the
// two above when their tool is missing; also Kotlin and Java, run through the repo's test step): operator swaps on the changed lines (== !=, < <=, && ||, + -, true false, !x x,
// and/or, not), one mutant at a time, tests run with `node .claude/kit/kit.mjs check --only test` (or "mutation".test in
// .claude/kit.json), the file restored after each. A mutant that does not compile counts as unviable, not as killed.
// .claude/kit.json: "mutation": {"max": 60, "test": "<command>", "exclude": ["src/generated/"]}
// Report: printed, and .trash/mutation/report.json (status per mutant: killed, survived, nocoverage, timeout, unviable).
// Exit: 0 = ran (whatever the score), 1 = could not judge (tests red before mutating, an engine failed), 2 = bad arguments.
import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { relative, resolve } from 'node:path';
import { exit } from '../lib.mjs';

export async function main(argv) {

  const flag = f => argv.includes(f);
  const val = f => (flag(f) ? argv[argv.indexOf(f) + 1] : undefined);
  const readJson = f => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return {}; } };
  const cfg = readJson('.claude/kit.json').mutation || {};
  const max = Number(val('--max') ?? cfg.max ?? 60);
  const engineArg = val('--engine');
  const OUT = '.trash/mutation';
  const bad = m => { console.log(`mutate: ${m}`); exit(2); };
  if (!Number.isInteger(max) || max < 1) bad('--max takes a whole number above 0');
  if (engineArg && !['builtin', 'auto'].includes(engineArg)) bad('--engine takes builtin or auto');
  const named = argv.filter((a, i) => !a.startsWith('--') && !['--base', '--max', '--engine'].includes(argv[i - 1]));
  const git = (...a) => spawnSync('git', ['-c', 'core.quotePath=false', ...a], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

  // A run that was stopped mid-mutant left one file mutated: put it back before anything reads the code.
  const BACKUP = `${OUT}/active.json`;
  const restore = () => { const a = readJson(BACKUP); if (a.file && typeof a.content === 'string') { writeFileSync(a.file, a.content); rmSync(BACKUP, { force: true }); return a.file; } return null; };
  const left = restore();
  if (left) console.log(`mutate: restored ${left} from an interrupted run`);

  // --- Languages the built-in engine reads. Strings and comments are blanked before matching, so only code is mutated.
  const BIN = [[' === ', ' !== '], [' !== ', ' === '], [' == ', ' != '], [' != ', ' == '], [' <= ', ' < '], [' >= ', ' > '], [' < ', ' <= '],
    [' > ', ' >= '], [' + ', ' - '], [' - ', ' + '], [' * ', ' / '], [' / ', ' * '], [' += ', ' -= '], [' -= ', ' += ']];
  const C_LOGIC = [[' && ', ' || '], [' || ', ' && ']];
  const LANGS = {
    js: { ext: /\.(m|c)?[jt]sx?$/, line: '//', block: ['/*', '*/'], quotes: ['"', "'", '`'], bools: ['true', 'false'], logic: C_LOGIC, bang: true,
      skip: /^\s*(import\b|export\s+(\*|\{[^}]*\})\s+from\b|['"]use (strict|client|server)['"])/ },
    rs: { ext: /\.rs$/, line: '//', block: ['/*', '*/'], quotes: ['"'], bools: ['true', 'false'], logic: C_LOGIC, bang: true,
      skip: /^\s*(use\b|pub\s+use\b|mod\s+\w+\s*;|pub\s+mod\s+\w+\s*;|#!?\[|extern\s+crate\b)/ },
    py: { ext: /\.py$/, line: '#', block: null, quotes: ['"', "'"], triple: true, bools: ['True', 'False'], logic: [[' and ', ' or '], [' or ', ' and ']], not: true,
      skip: /^\s*(import\b|from\s+\S+\s+import\b|@)/ },
    kt: { ext: /\.(kt|java)$/, line: '//', block: ['/*', '*/'], quotes: ['"', "'"], triple: true, bools: ['true', 'false'], logic: C_LOGIC, bang: true,
      skip: /^\s*(import\b|package\b|@)/ },
    go: { ext: /\.go$/, line: '//', block: ['/*', '*/'], quotes: ['"', '`', "'"], raw: '`', bools: ['true', 'false'], logic: C_LOGIC, bang: true,
      skip: /^\s*(import\b|package\b|"[^"]*"\s*$)/ },
  };
  const langOf = f => Object.keys(LANGS).find(k => LANGS[k].ext.test(f) && !/\.d\.[mc]?ts$/.test(f));
  // Never mutated: tests, generated and vendored code, config, the kit's own files (.claude/).
  const NOT_CODE = [/(^|\/)(__tests__|__mocks__|tests?|androidTest|testFixtures|e2e|spec|specs|fixtures?|testdata|node_modules|dist|build|out|target|vendor|coverage|migrations|reports|docs|\.[^/]+)\//,
    /\.(test|spec)\.[^/]+$/, /_test\.(go|py)$/, /(^|\/)(test_[^/]*|conftest|setup|manage)\.py$/, /(^|\/)[^/]*\.config\.[^/]+$/];
  const excluded = f => NOT_CODE.some(re => re.test(f)) || (cfg.exclude || []).some(p => f === p || f.startsWith(p.endsWith('/') ? p : `${p}/`));

  // --- What changed: file -> line ranges ([start, end], 1-based). null = the whole file.
  const targets = new Map();
  let base = null;
  if (named.length) {
    for (const f of named) {
      const rel = relative('.', resolve(f)).split('\\').join('/');
      if (!existsSync(rel)) bad(`no such file: ${f}`);
      targets.set(rel, null);
    }
  } else {
    base = val('--base') || 'HEAD';
    if (git('rev-parse', '--verify', '--quiet', `${base}^{commit}`).status !== 0)
      bad(`--base ${base} is not a commit here (a branch, tag or commit id; for a feature use its start commit)`);
    const d = git('diff', '-U0', '--no-color', '--no-ext-diff', '--merge-base', base);
    if (d.status !== 0) bad(`git diff failed: ${d.stderr.trim()}`);
    let file = null;
    for (const line of d.stdout.split('\n')) {
      if (line.startsWith('+++ ')) { file = line === '+++ /dev/null' ? null : line.slice(6); continue; }
      const h = file && line.match(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/);
      if (!h) continue;
      const start = Number(h[1]), count = h[2] === undefined ? 1 : Number(h[2]);
      if (!count) continue; // lines only removed: nothing left to mutate
      if (!targets.has(file)) targets.set(file, []);
      targets.get(file).push([start, start + count - 1]);
    }
    for (const f of git('ls-files', '--others', '--exclude-standard').stdout.split('\n').filter(Boolean)) targets.set(f, null);
  }
  for (const f of [...targets.keys()]) if (!existsSync(f) || !langOf(f) || excluded(f)) targets.delete(f);

  // --- Which engine mutates which files.
  const hasStryker = existsSync('node_modules/@stryker-mutator/core/package.json');
  const hasCargoMutants = () => existsSync('Cargo.toml') && spawnSync('cargo', ['mutants', '--version'], { stdio: 'ignore' }).status === 0;
  const groups = { stryker: [], cargo: [], builtin: [] };
  for (const f of targets.keys()) {
    const lang = langOf(f);
    if (engineArg !== 'builtin' && lang === 'js' && hasStryker) groups.stryker.push(f);
    else if (engineArg !== 'builtin' && lang === 'rs' && hasCargoMutants()) groups.cargo.push(f);
    else groups.builtin.push(f);
  }
  const where = base ? `lines changed since ${base === 'HEAD' ? 'HEAD (uncommitted)' : `the merge base with ${base}`}` : 'whole files';
  if (!targets.size) { console.log(`mutate: nothing to mutate (${where}: no source lines in a language it knows; tests and config are skipped)`); exit(0); }
  const rangeText = f => (targets.get(f) ? targets.get(f).map(([s, e]) => (s === e ? `${s}` : `${s}-${e}`)).join(',') : 'all');
  const inRange = (f, n) => !targets.get(f) || targets.get(f).some(([s, e]) => n >= s && n <= e);

  // --- Built-in engine: blank strings and comments, then one mutant per operator found on a changed line.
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
  function mutantsFor(file) {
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

  const listOnly = flag('--list');
  console.log(`mutate: ${where} · ${targets.size} file(s)`);
  for (const [eng, files] of Object.entries(groups)) for (const f of files) console.log(`  ${eng.padEnd(8)} ${f} (lines ${rangeText(f)})`);

  // Plan the built-in mutants: spread the cap over the files, round robin, so one big file cannot use it all.
  const planFor = files => {
    const perFile = files.map(mutantsFor);
    const plan = [];
    for (let k = 0; plan.length < max && perFile.some(l => l.length > k); k++) for (const l of perFile) if (l[k] && plan.length < max) plan.push(l[k]);
    const planned = perFile.reduce((n, l) => n + l.length, 0);
    if (files.length) console.log(`  builtin: ${plan.length} mutant(s)${planned > plan.length ? ` (${planned - plan.length} more over the cap of ${max}: --max)` : ''}`);
    return plan;
  };
  if (listOnly) {
    for (const m of planFor(groups.builtin)) console.log(`    ${m.file}:${m.line}:${m.col} ${m.original} -> ${m.replacement}`);
    exit(0);
  }

  mkdirSync(OUT, { recursive: true });
  const results = [];
  const failures = [];
  const tail = s => String(s).trim().split('\n').slice(-12).map(l => `  ${l}`).join('\n');

  // --- Stryker (JS/TS): one run over every range, its JSON report read back.
  if (groups.stryker.length) {
    const stryArgs = ['--no-install', 'stryker', 'run', '--mutate', groups.stryker.map(f => (targets.get(f) ? targets.get(f).map(([s, e]) => `${f}:${s}-${e}`).join(',') : f)).join(','),
      '--reporters', 'clear-text,json'];
    const hasConfig = ['stryker.config.json', 'stryker.config.mjs', 'stryker.config.js', 'stryker.conf.json', 'stryker.conf.mjs', 'stryker.conf.js', '.stryker.conf.json'].some(existsSync);
    const runner = ['vitest', 'jest', 'mocha'].find(r => existsSync(`node_modules/@stryker-mutator/${r}-runner/package.json`));
    if (!hasConfig && runner) stryArgs.push('--testRunner', runner);
    const reportFile = 'reports/mutation/mutation.json';
    rmSync(reportFile, { force: true });
    console.log(`stryker: running${runner && !hasConfig ? ` (${runner} runner)` : ''}...`);
    const r = spawnSync('npx', stryArgs, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, FORCE_COLOR: '0' } });
    writeFileSync(`${OUT}/stryker.log`, `${r.stdout || ''}${r.stderr || ''}`);
    const report = readJson(reportFile);
    if (r.status !== 0 && /No tests were (executed|found)/.test(`${r.stdout}${r.stderr}`)) {
      // No test imports any of these files, so every mutant would live: the built-in engine runs them and shows each one.
      console.log('stryker: no test imports these files; the built-in engine runs them instead');
      groups.builtin.push(...groups.stryker);
    } else if (r.status !== 0 || !report.files) failures.push(`stryker (exit ${r.status}), log ${OUT}/stryker.log:\n${tail(`${r.stdout}${r.stderr}`)}`);
    else {
      const STATUS = { Killed: 'killed', Timeout: 'timeout', Survived: 'survived', NoCoverage: 'nocoverage', CompileError: 'unviable', RuntimeError: 'unviable' };
      for (const [name, f] of Object.entries(report.files)) {
        const file = relative('.', resolve(name)).split('\\').join('/');
        const src = (f.source || '').split('\n');
        for (const m of f.mutants || []) {
          if (!STATUS[m.status]) continue;
          const { start, end } = m.location;
          const original = start.line === end.line ? (src[start.line - 1] || '').slice(start.column - 1, end.column - 1) : `${(src[start.line - 1] || '').slice(start.column - 1)}...`;
          results.push({ engine: 'stryker', file, line: start.line, col: start.column, status: STATUS[m.status], mutator: m.mutatorName, original, replacement: m.replacement ?? '' });
        }
      }
    }
  }

  // --- cargo-mutants (Rust): the same diff, read through --in-diff; whole files through --file.
  if (groups.cargo.length) {
    const wholes = groups.cargo.filter(f => !targets.get(f));
    const ranged = groups.cargo.filter(f => targets.get(f));
    const args = ['mutants', '--output', OUT, '--no-shuffle', '--colors', 'never'];
    if (ranged.length) {
      let diff = git('diff', '-U0', '--no-color', '--no-ext-diff', '--merge-base', base, '--', ...ranged).stdout;
      writeFileSync(`${OUT}/changes.diff`, diff);
      args.push('--in-diff', `${OUT}/changes.diff`);
    }
    if (wholes.length && !ranged.length) for (const f of wholes) args.push('--file', f);
    const runs = ranged.length && wholes.length ? [args, ['mutants', '--output', OUT, '--no-shuffle', '--colors', 'never', ...wholes.flatMap(f => ['--file', f])]] : [args];
    for (const a of runs) {
      console.log('cargo-mutants: running...');
      rmSync(`${OUT}/mutants.out`, { recursive: true, force: true });
      const r = spawnSync('cargo', a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
      writeFileSync(`${OUT}/cargo-mutants.log`, `${r.stdout || ''}${r.stderr || ''}`);
      if (![0, 2, 3].includes(r.status)) { failures.push(`cargo-mutants (exit ${r.status}${r.status === 4 ? ': the tests fail before mutating' : ''}), log ${OUT}/cargo-mutants.log:\n${tail(`${r.stdout}${r.stderr}`)}`); continue; }
      for (const [list, status] of [['caught', 'killed'], ['missed', 'survived'], ['timeout', 'timeout'], ['unviable', 'unviable']]) {
        const listFile = `${OUT}/mutants.out/${list}.txt`;
        const text = existsSync(listFile) ? readFileSync(listFile, 'utf8') : '';
        for (const l of text.split('\n').filter(Boolean)) {
          const m = l.match(/^(.+?):(\d+):(\d+): (.*)$/);
          if (m) results.push({ engine: 'cargo-mutants', file: m[1], line: Number(m[2]), col: Number(m[3]), status, mutator: 'cargo-mutants', original: '', replacement: m[4] });
        }
      }
    }
  }

  // --- Built-in engine: tests once clean (baseline), then once per mutant, the file restored after each.
  const plan = planFor(groups.builtin);
  if (plan.length) {
    const testCmd = cfg.test ? (Array.isArray(cfg.test) ? cfg.test.map(String) : String(cfg.test).trim().split(/\s+/)) : ['node', '.claude/kit/kit.mjs', 'check', '--only', 'test'];
    let current = null;
    const stop = c => { try { process.kill(-c.pid, 'SIGKILL'); } catch { c.kill('SIGKILL'); } };
    for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { if (current) stop(current); restore(); process.exit(130); });
    const runTests = limitMs => new Promise(done => {
      const t0 = Date.now();
      const child = spawn(testCmd[0], testCmd.slice(1), { detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, FORCE_COLOR: '0', CI: '1' } });
      current = child;
      let out = '';
      const keep = d => { out = (out + d).slice(-20000); };
      child.stdout.on('data', keep); child.stderr.on('data', keep);
      let timedOut = false;
      const timer = limitMs ? setTimeout(() => { timedOut = true; stop(child); }, limitMs) : null;
      child.on('error', e => { clearTimeout(timer); current = null; done({ code: 127, out: `${testCmd[0]}: ${e.message}`, ms: Date.now() - t0, timedOut }); });
      child.on('close', code => { clearTimeout(timer); current = null; done({ code, out, ms: Date.now() - t0, timedOut }); });
    });
    console.log(`builtin: tests before mutating (${testCmd.join(' ')})...`);
    const baseRun = await runTests(0);
    writeFileSync(`${OUT}/baseline.log`, baseRun.out);
    if (baseRun.code !== 0) failures.push(`builtin: the tests fail before any mutation, so no mutant can be judged. Make them green first. Log ${OUT}/baseline.log:\n${tail(baseRun.out)}`);
    else {
      const limit = Math.max(10000, baseRun.ms * 3 + 5000);
      const UNVIABLE = /could not compile|error\[E\d{4}\]|\[build failed\]|\bSyntaxError\b|\bIndentationError\b|error TS\d{4}|Transform failed|Unexpected token/;
      const originals = new Map();
      let n = 0;
      for (const m of plan) {
        if (!originals.has(m.file)) originals.set(m.file, readFileSync(m.file, 'utf8'));
        const original = originals.get(m.file);
        const lines = original.split('\n');
        lines[m.line - 1] = m.text;
        writeFileSync(BACKUP, JSON.stringify({ file: m.file, content: original }));
        writeFileSync(m.file, lines.join('\n'));
        let r;
        try { r = await runTests(limit); } finally { writeFileSync(m.file, original); rmSync(BACKUP, { force: true }); }
        const status = r.timedOut ? 'timeout' : r.code === 0 ? 'survived' : UNVIABLE.test(r.out) ? 'unviable' : 'killed';
        results.push({ engine: 'builtin', file: m.file, line: m.line, col: m.col, status, mutator: 'operator', original: m.original, replacement: m.replacement });
        process.stdout.write(`\r  builtin: ${++n}/${plan.length}`);
      }
      process.stdout.write('\n');
    }
  }

  // --- Report: score per file and overall, then every survivor (the agent's to-do list).
  const byFile = {};
  const tally = () => ({ killed: 0, timeout: 0, survived: 0, nocoverage: 0, unviable: 0 });
  const total = tally();
  for (const r of results) { (byFile[r.file] ||= tally())[r.status]++; total[r.status]++; }
  const score = t => { const caught = t.killed + t.timeout, judged = caught + t.survived + t.nocoverage; return judged ? Math.round((caught / judged) * 1000) / 10 : null; };
  const pct = s => (s == null ? 'n/a' : `${s}%`);
  const alive = results.filter(r => r.status === 'survived' || r.status === 'nocoverage').sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  writeFileSync(`${OUT}/report.json`, JSON.stringify({ base, when: new Date().toISOString(), score: score(total), total,
    files: Object.fromEntries(Object.entries(byFile).map(([f, t]) => [f, { ...t, score: score(t) }])), mutants: results }, null, 2) + '\n');
  for (const [f, t] of Object.entries(byFile).sort()) console.log(`  ${pct(score(t)).padStart(6)}  ${f} (${t.killed + t.timeout} caught, ${t.survived} survived${t.nocoverage ? `, ${t.nocoverage} no coverage` : ''}${t.unviable ? `, ${t.unviable} unviable` : ''})`);
  for (const r of alive) console.log(`${r.status === 'survived' ? 'SURVIVED' : 'NOCOVER '} ${r.file}:${r.line}:${r.col} ${r.original ? `\`${r.original}\` -> ` : ''}\`${r.replacement}\`${r.mutator !== 'operator' ? ` (${r.mutator})` : ''}`);
  for (const f of failures) console.log(`FAIL ${f}`);
  console.log(`mutate: score ${pct(score(total))} · ${total.killed + total.timeout} caught · ${total.survived} survived · ${total.nocoverage} no coverage · ${total.unviable} unviable · report ${OUT}/report.json`);
  if (alive.length) console.log('mutate: kill each survivor with a test that fails on it (never by changing the code); an equivalent mutant (same behavior) is named with its reason instead.');
  exit(failures.length ? 1 : 0);
  return 0;
}
