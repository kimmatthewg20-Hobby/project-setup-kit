// Learned checks: a mistake made twice becomes a check that fails the build. Rules live in .claude/learned-checks.json and are
// only ever added (the guard protects the file; loosening one takes Kim). Prefer a linter rule or a test when one fits.
//   node .claude/kit/kit.mjs learned                 run every rule (pre-commit, check, CI); clean files leave the exceptions
//   node .claude/kit/kit.mjs learned --add '<json>' [--grandfather]   {"id","why","files":["src/**/*.tsx"],"pattern","message"}
//                                                   (+ "flags", "unless"); existing hits fail the add unless grandfathered
//   node .claude/kit/kit.mjs learned --list          show the rules
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { exit, git } from '../lib.mjs';

export async function main(argv) {
  const FILE = '.claude/learned-checks.json';
  const args = argv;
  const data = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : { rules: [] };
  const save = () => writeFileSync(FILE, `${JSON.stringify(data, null, 2)}\n`);
  const globRe = g => new RegExp(`^${g.replace(/[.+^$()|[\]\\]/g, '\\$&').replace(/\{([^}]*)\}/g, (_, a) => `(?:${a.split(',').join('|')})`)
    .replace(/\*\*\//g, '\u0000').replace(/\*\*/g, '.*').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]').replace(/\u0000/g, '(?:.*/)?')}$`);
  let all;
  const repoFiles = () => all ??= git(['ls-files', '-co', '--exclude-standard'], { throws: true })
    .split('\n').filter(f => f && existsSync(f));
  const hitsOf = rule => {
    const res = rule.files.map(globRe), re = new RegExp(rule.pattern, (rule.flags || '').replace('g', '')), unless = rule.unless && new RegExp(rule.unless);
    const hits = [];
    for (const f of repoFiles()) {
      if (!res.some(r => r.test(f))) continue;
      let text; try { text = readFileSync(f, 'utf8'); } catch { continue; }
      if (unless && unless.test(text)) continue;
      text.split('\n').forEach((l, i) => { if (re.test(l)) hits.push({ f, line: i + 1, text: l.trim().slice(0, 100) }); });
    }
    return hits;
  };

  if (args[0] === '--list') {
    for (const r of data.rules) console.log(`learned/${r.id}: ${r.message}  [${r.files.join(', ')}]${r.exceptions?.length ? `  (${r.exceptions.length} grandfathered)` : ''}`);
    if (!data.rules.length) console.log('no learned checks yet');
    exit(0);
  }

  if (args[0] === '--add') {
    let rule;
    try { rule = JSON.parse(args[1]); } catch { console.error('learned: --add needs one JSON argument in single quotes'); exit(2); }
    for (const k of ['id', 'why', 'files', 'pattern', 'message']) if (!rule[k]) { console.error(`learned: rule needs "${k}"`); exit(2); }
    if (!/^[a-z0-9][a-z0-9-]*$/.test(rule.id)) { console.error('learned: id must be kebab-case'); exit(2); }
    if (data.rules.some(r => r.id === rule.id)) { console.error(`learned: ${rule.id} already exists (rules are never replaced; add a new id)`); exit(2); }
    if (!Array.isArray(rule.files)) rule.files = [rule.files];
    try { new RegExp(rule.pattern, (rule.flags || '').replace('g', '')); if (rule.unless) new RegExp(rule.unless); } catch (e) { console.error(`learned: bad regex: ${e.message}`); exit(2); }
    const hits = hitsOf(rule);
    const files = [...new Set(hits.map(h => h.f))];
    if (hits.length && !args.includes('--grandfather')) {
      console.log(`learned: ${rule.id} already has ${hits.length} hit(s). Fix them first, or add with --grandfather to list those files as exceptions:`);
      hits.slice(0, 20).forEach(h => console.log(`  ${h.f}:${h.line}  ${h.text}`));
      exit(1);
    }
    data.rules.push({ id: rule.id, added: new Date().toISOString().slice(0, 10), why: rule.why, files: rule.files, pattern: rule.pattern,
      ...(rule.flags ? { flags: rule.flags } : {}), ...(rule.unless ? { unless: rule.unless } : {}), message: rule.message, exceptions: files });
    save();
    console.log(`learned: added learned/${rule.id}${files.length ? ` (${files.length} file(s) grandfathered)` : ''}`);
    exit(0);
  }

  let failed = 0, tightened = false;
  for (const rule of data.rules) {
    const ex = new Set(rule.exceptions || []);
    const hits = hitsOf(rule);
    const hitFiles = new Set(hits.map(h => h.f));
    const clean = [...ex].filter(f => !hitFiles.has(f));
    if (clean.length) { rule.exceptions = [...ex].filter(f => hitFiles.has(f)); tightened = true; }
    for (const h of hits.filter(h => !ex.has(h.f))) { failed++; console.log(`learned/${rule.id} ${h.f}:${h.line}  ${rule.message}\n    ${h.text}`); }
  }
  if (tightened) { save(); console.log('learned: exceptions that are clean now were removed'); }
  if (failed) { console.log(`learned checks: ${failed} hit(s). Fix the code; never loosen a rule.`); exit(1); }
  console.log(`learned checks: ${data.rules.length} rule(s), all clean`);
  return 0;
}
