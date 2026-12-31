// Which guard rules fire, read from .claude/state/guard.log (the guard's last 500 blocks and one-gate allows). Read-only:
// trim the guard from this evidence, not from guesses.
//   node .claude/kit/kit.mjs guard-stats [--days N]   blocks per rule id, most first, with the commands' first words; repeats
//                                                      (the same block again within 10 minutes: Claude tried it again); the
//                                                      one-gate allows (what ran on Kim's "I authorize"); rule ids that never
//                                                      fired in the window (candidates to review)
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs, readText, repoRoot, KIT_HOME } from '../lib.mjs';
import { DANGER } from '../danger.mjs';

// Every rule id the guard can print: no('<id>' ...) calls and GIT_RULES entries ('<id>', '<what it blocks>') in guard.mjs and
// deps.mjs, and danger.mjs.
export function ruleIds(texts) {
  const ids = new Set(DANGER.map(d => d.id));
  for (const t of texts) for (const m of t.matchAll(/\bno\('([a-z]+(?:-[a-z]+)*)'|[\s[]'([a-z]+(?:-[a-z]+)+)',\s'[a-zA-Z][^'\n]*\s/g)) ids.add(m[1] || m[2]);
  return [...ids].sort();
}

// Lines: "<ISO time> <id> <tool> <first words>"; allows have the id "allow:<id>".
export function stats(text, { since = 0, ids = [] } = {}) {
  const rows = text.split('\n').map(l => l.match(/^(\S+) (\S+) (\S+) ?(.*)$/)).filter(Boolean)
    .map(([, at, id, tool, head]) => ({ t: Date.parse(at), id, tool, head })).filter(r => r.t >= since);
  const blocks = new Map(), allows = new Map();
  let repeats = 0;
  const last = new Map();
  for (const r of rows) {
    const allow = r.id.startsWith('allow:');
    const map = allow ? allows : blocks, id = allow ? r.id.slice(6) : r.id;
    const e = map.get(id) || { n: 0, heads: new Map() };
    e.n++;
    const h = r.head || r.tool;
    e.heads.set(h, (e.heads.get(h) || 0) + 1);
    map.set(id, e);
    if (!allow) {
      const k = `${id} ${h}`;
      if (r.t - (last.get(k) ?? -Infinity) < 10 * 60000) repeats++;
      last.set(k, r.t);
    }
  }
  const sorted = m => [...m.entries()].sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0]))
    .map(([id, e]) => ({ id, n: e.n, heads: [...e.heads.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([h, n]) => (n > 1 ? `${h} (${n})` : h)) }));
  return { total: rows.length, blocks: sorted(blocks), allows: sorted(allows), repeats, quiet: ids.filter(id => !blocks.has(id)) };
}

export async function main(argv) {
  const args = parseArgs(argv, { values: ['--days'] });
  const days = Number(args.values['--days'] || 0);
  const root = repoRoot() || process.cwd();
  const texts = ['../hooks/guard.mjs', 'cmd/deps.mjs'].map(f => { try { return readFileSync(join(KIT_HOME, f), 'utf8'); } catch { return ''; } });
  const s = stats(readText(join(root, '.claude/state/guard.log')), { since: days ? Date.now() - days * 86400000 : 0, ids: ruleIds(texts) });
  if (!s.total) { console.log('guard-stats: no blocks or one-gate allows logged yet (.claude/state/guard.log)'); return 0; }
  const line = r => `  ${String(r.n).padStart(4)}  ${r.id.padEnd(18)} ${r.heads.join(' · ')}`;
  console.log(`guard-stats: ${s.total} line(s)${days ? ` in the last ${days} day(s)` : ''} in .claude/state/guard.log`);
  console.log(`Blocks (${s.blocks.reduce((a, r) => a + r.n, 0)}; ${s.repeats} repeated within 10 minutes):`);
  console.log(s.blocks.length ? s.blocks.map(line).join('\n') : '  none');
  console.log(`One-gate allows on Kim's "I authorize" (${s.allows.reduce((a, r) => a + r.n, 0)}):`);
  console.log(s.allows.length ? s.allows.map(line).join('\n') : '  none');
  console.log(`Never fired here (${s.quiet.length}): ${s.quiet.join(', ') || 'none'}`);
  console.log('A rule that never fires costs nothing; one that fires on harmless work is a kit bug: fix it in the kit repo with a guard case.');
  return 0;
}
