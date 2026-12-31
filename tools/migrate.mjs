// Migrations for `kit.mjs update`, keyed on what the repo HAS, never on its version number (a version number can be wrong:
// a hand edit, an older installer, a half-finished update). Each migration finds its old state, fixes it and says so; run
// twice it finds nothing the second time. Repos from v6.0 on are covered; older ones get a fresh install.
// A migration gets `io`: exists(rel), read(rel), write(rel, text), trash(rel), say(tag, text), cfg (kit.json, edit in place),
// defaults (defaults.json), kitHas(rel) (the new kit ships this file). A `legacy` migration acts on names a repo may reuse
// after v7 (scripts/report.mjs, a "## Git" section), so it runs only on a repo still on a v6 layout.

// Every file a v6.x kit installed (files/kit/ from v6.0 to v6.9), plus older kit leftovers and the worker tiers that
// apply-models.mjs wrote. update moves the ones the new kit no longer ships to .trash/.
export const V6_PATHS = [
  '.claude/KIT-GUIDE.md', '.claude/agents/Explore.md', '.claude/agents/doubter.md', '.claude/output-styles/caveman.md',
  ...['guard.js', 'package.json', 'prompt.js', 'run.sh', 'session.js', 'statusline.js', 'unlock.js', 'route.sh'].map(f => `.claude/hooks/${f}`),
  ...['create-verification-skill', 'deliver', 'feature', 'fix', 'kit-review', 'maintain-verification-skill', 'mutation-testing',
    'reflect', 'report', 'verify-ticket', 'webperf', 'ship'].map(s => `.claude/skills/${s}/SKILL.md`),
  ...['apply-models.mjs', 'test-hooks.mjs', 'worker-body.md', 'set-models.mjs'].map(f => `.claude/tools/${f}`),
  ...['check', 'commit-identity', 'dep-check', 'floor-guard', 'install-tool', 'learned-checks', 'mutate', 'push-gate',
    'quality-ratchet', 'report', 'secret-scan', 'swarm', 'trash', 'prove', 'proof-gate'].map(f => `scripts/${f}.mjs`),
  'scripts/learned-checks.json',
  ...['sonnet-low', 'sonnet', 'sonnet-high', 'opus', 'opus-high', 'fable', 'haiku'].map(t => `.claude/agents/worker-${t}.md`),
];

// v6 kit scripts and the CLI command that replaced each (null: gone, the line is dropped).
export const OLD_SCRIPTS = {
  'secret-scan': 'secrets', 'learned-checks': 'learned', 'dep-check': 'deps', 'commit-identity': 'identity', 'floor-guard': 'floor',
  'push-gate': 'push-gate', check: 'check', trash: 'trash', mutate: 'mutate', swarm: 'swarm', report: 'report',
  'install-tool': 'install-tool', 'quality-ratchet': null, 'proof-gate': null, prove: null,
};
const OLD_RE = /node\s+(?:\.\/)?scripts\/([\w-]+)\.mjs/g;
// `node scripts/check.mjs --skip test` -> `node .claude/kit/kit.mjs check --skip test`; hashFiles('scripts/x.mjs') -> the CLI.
export const rewriteScripts = text => text
  .replace(OLD_RE, (m, s) => (OLD_SCRIPTS[s] ? `node .claude/kit/kit.mjs ${OLD_SCRIPTS[s]}` : m))
  .replace(/hashFiles\('scripts\/[\w-]+\.mjs'\)/g, "hashFiles('.claude/kit/kit.mjs')");

import { createHash } from 'node:crypto';

const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
// templates/CLAUDE.md's production line since v7.5 (a test keeps the two equal).
export const NEW_PRODUCTION_LINE = '- Production data and services: local database only; schema changes are migration files that CI applies after Kim\'s "I authorize". Always / Ask first / Never: `.claude/rules/kit.md`.';

// Remove the YAML list item (a CI step) that holds line i: from its `- ` line to the next item or a shallower line.
function dropStep(lines, i) {
  let start = i;
  while (start > 0 && !/^\s*- /.test(lines[start])) start--;
  const indent = lines[start].search(/\S/);
  let end = start + 1;
  while (end < lines.length && (!lines[end].trim() || lines[end].search(/\S/) > indent)) end++;
  lines.splice(start, end - start);
}

// CLAUDE.md sections a v6 kit wrote (the v6 template's headings). v7 keeps them in .claude/rules/kit.md.
export const KIT_SECTION = /^## (How code is written|Safety|Shell commands|Git|Router|Planning cares about the long term|How we work)( \(.*\))?\s*$/;
// Every line the v6.0-v6.9 templates had in those sections, as lineHash (a test rebuilds it from git): any other line there
// is Kim's own and stays in CLAUDE.md.
export const lineHash = l => createHash('sha256').update(l.replace(/\s+/g, ' ').trim()).digest('hex').slice(0, 10);
export const V6_LINES = new Set('035f806390 055dc23d7d 07c11e878c 09edcc991c 0ba95cff2e 0f470961db 10f40448cc 13e7b1c714 16b86a7bfd 176681f0f0 195ae46457 20b4240bae 244eee805e 28a688973a 28bef8abdc 2be4ec71bd 2c4a5b5d36 2fc16cea26 30f93baf05 32077d7f95 3862b08e16 3bba78445f 4199ba454d 41e4320d86 4302ead6d4 45c75d3b07 465d62d42e 510929e937 546bd14ab8 5502d8c793 5553a6fb7f 55d6de2b10 5663576707 66847d6b65 6d1dce2bd5 6d551681d5 7a664089c1 7c754ae47e 80b0e2ffdf 874a6d2c7a 874aa9e89d 8a3464f3cd 8e50b330af 90f2b432f4 921d2c1dfd 93a8dd0331 945ecb56b6 9950ccada7 9fbf652cc8 a774e3d7f0 a9fc7098c8 aac97d0d83 b2030ca09f b59dfd8c8b b71698308f c3b7f42a2e cd071fa23a dbc3537672 e667ce35b0 e9fe05fd9e f4c8c08c23 f6a07a56ba f782232db0 fadfa4dae9 fb4e912214 fbd2cea139 ff62fba311'.split(' '));
// The ratchet is gone: drop a " · "-separated part (or the whole line) that names it.
const dropRatchet = text => text.split('\n').flatMap(l => (!/quality-ratchet/.test(l) ? [l]
  : l.includes(' · ') ? [l.split(' · ').filter(p => !/quality-ratchet/.test(p)).join(' · ')] : [])).join('\n');

export const MIGRATIONS = [
  { id: 'learned-checks', run(io) { // scripts/learned-checks.json (v6) -> .claude/learned-checks.json; rules only grow
    if (!io.exists('scripts/learned-checks.json')) return;
    const read = rel => { try { return JSON.parse(io.read(rel)); } catch { return null; } };
    const old = read('scripts/learned-checks.json');
    if (!old) return io.say('KEPT', 'scripts/learned-checks.json (not valid JSON: merge its rules into .claude/learned-checks.json by hand)');
    const cur = (io.exists('.claude/learned-checks.json') && read('.claude/learned-checks.json')) || { rules: [] };
    const ids = new Set((cur.rules || []).map(r => r.id));
    const added = (old.rules || []).filter(r => !ids.has(r.id));
    if (added.length || !io.exists('.claude/learned-checks.json')) {
      io.write('.claude/learned-checks.json', `${JSON.stringify({ ...old, ...cur, rules: [...(cur.rules || []), ...added] }, null, 2)}\n`);
    }
    io.trash('scripts/learned-checks.json');
    io.say('MIGRATED', `learned checks -> .claude/learned-checks.json (${(old.rules || []).length} rule(s) kept)`);
  } },

  { id: 'budget', run(io) { // usageGuard + untilDone (v5.2-v6.9) and old budget keys -> one budget block; defaults and unknown keys dropped
    const { cfg, defaults } = io;
    const stale = isObj(cfg.budget) && Object.keys(cfg.budget).some(k => !(k in defaults.budget)); // e.g. 7.0-dev normalAt5h
    if (!('usageGuard' in cfg) && !('untilDone' in cfg) && !stale) return;
    const merged = { ...(isObj(cfg.usageGuard) ? cfg.usageGuard : {}), ...(isObj(cfg.untilDone) ? cfg.untilDone : {}), ...(isObj(cfg.budget) ? cfg.budget : {}) };
    const budget = Object.fromEntries(Object.entries(merged).filter(([k, v]) => k in defaults.budget && v !== defaults.budget[k]));
    delete cfg.usageGuard; delete cfg.untilDone; delete cfg.budget;
    if (Object.keys(budget).length) cfg.budget = budget;
    const dropped = Object.keys(merged).filter(k => !(k in defaults.budget));
    io.say('MIGRATED', `.claude/kit.json usageGuard/untilDone -> budget (${Object.keys(budget).length ? `kept ${Object.keys(budget).join(', ')}` : 'nothing differs from the defaults'}${dropped.length ? `; dropped ${dropped.join(', ')} (the 5-hour guard is gone: Claude Code continues after the reset)` : ''})`);
  } },

  { id: 'stages', run(io) { // prose-era switches -> stages: mutation.off -> stages.mutation "off"; review.per -> stages.review
    const { cfg } = io;
    const moves = [];
    if (isObj(cfg.mutation) && 'off' in cfg.mutation) {
      if (cfg.mutation.off === true) (cfg.stages = isObj(cfg.stages) ? cfg.stages : {}).mutation = 'off';
      delete cfg.mutation.off; moves.push('mutation.off');
      if (!Object.keys(cfg.mutation).length) delete cfg.mutation;
    }
    if ('review' in cfg) {
      const per = isObj(cfg.review) ? cfg.review.per : undefined;
      if (per === 'ticket' || per === 'feature') (cfg.stages = isObj(cfg.stages) ? cfg.stages : {}).review = per;
      delete cfg.review; moves.push('review.per');
    }
    if (moves.length) io.say('MIGRATED', `.claude/kit.json ${moves.join(', ')} -> stages`);
  } },

  { id: 'claude-md-production-line', run(io) { // v7.5: production migrations go through CI; the template's old line, word for word only
    const old = '- Production data and services: dev or local database only. Kim applies production migrations.';
    if (!io.exists('CLAUDE.md') || !io.read('CLAUDE.md').split('\n').includes(old)) return;
    io.write('CLAUDE.md', io.read('CLAUDE.md').split('\n').map(l => (l === old ? NEW_PRODUCTION_LINE : l)).join('\n'));
    io.say('MIGRATED', 'CLAUDE.md: the production line now says CI applies migrations (your other text kept)');
  } },

  { id: 'ci-and-package-scripts', legacy: true, run(io) { // CI and package.json call the v6 scripts: point them at the CLI, drop the ratchet
    for (const rel of [...io.list('.github/workflows').filter(f => /\.ya?ml$/.test(f)).map(f => `.github/workflows/${f}`), 'package.json']) {
      if (!io.exists(rel)) continue;
      const text = io.read(rel);
      let next = rewriteScripts(text);
      if (rel.endsWith('.yml') || rel.endsWith('.yaml')) {
        const lines = next.split('\n');
        for (let i = lines.findIndex(l => /quality-ratchet/.test(l)); i >= 0; i = lines.findIndex(l => /quality-ratchet/.test(l))) dropStep(lines, i);
        next = lines.join('\n');
      }
      if (next !== text) { io.write(rel, next); io.say('MIGRATED', `${rel}: v6 scripts -> node .claude/kit/kit.mjs`); }
    }
  } },

  { id: 'dead-state', legacy: true, run(io) { // files only removed kit features used: ratchet baseline, Fable choice, usage guard
    for (const rel of ['quality-baseline.json', '.claude/models.json', '.claude/state/surface.json', '.claude/state/budget.json'])
      if (io.exists(rel)) { io.trash(rel); io.say('REMOVED', `${rel} (its kit feature is gone)`); }
  } },

  { id: 'matt-code-review', legacy: true, run(io) { // v6.8: Matt's code-review skill hid the built-in /code-review
    if (!io.exists('.claude/skills/code-review/SKILL.md')) return;
    io.trash('.claude/skills/code-review');
    if (io.exists('skills-lock.json')) {
      try {
        const lock = JSON.parse(io.read('skills-lock.json'));
        const skills = lock.skills || lock;
        if (isObj(skills) && 'code-review' in skills) { delete skills['code-review']; io.write('skills-lock.json', `${JSON.stringify(lock, null, 2)}\n`); }
      } catch { /* not ours to repair */ }
    }
    io.say('REMOVED', '.claude/skills/code-review (Matt\'s; the built-in /code-review is used)');
  } },

  { id: 'claude-md-kit-sections', legacy: true, run(io) { // kit rules moved out of Kim's CLAUDE.md into .claude/rules/kit.md
    if (!io.kitHas('.claude/rules/kit.md') || !io.exists('CLAUDE.md')) return;
    const keep = [], gone = [], kim = []; // kim: Kim's own lines in a kit section, each under its old heading
    let into = keep, head = '', last = '';
    for (const l of io.read('CLAUDE.md').split('\n')) {
      if (/^#{1,2} /.test(l)) { into = KIT_SECTION.test(l) ? gone : keep; head = l.replace(/^## | \(.*\)\s*$/g, ''); }
      else if (into === gone && l.trim() && !V6_LINES.has(lineHash(l))) { if (last !== head) kim.push(`### ${head}`); kim.push(l); last = head; }
      into.push(l);
    }
    if (!gone.length) return;
    let text = keep.join('\n').replace(/\n{3,}/g, '\n\n');
    if (kim.length) text = `${text.trimEnd()}\n\n## Kept from the old kit sections\n<!-- your own lines; the kit's rules are now in .claude/rules/kit.md -->\n${kim.join('\n')}\n`;
    io.write('CLAUDE.md', text);
    const saved = 'docs/agents/claude-md-v6-sections.md'; // tracked: every machine keeps the old text
    io.write(saved, `${io.exists(saved) ? `${io.read(saved)}\n` : '# CLAUDE.md sections the v6 kit wrote (moved to .claude/rules/kit.md)\n'}<!-- removed by kit update ${new Date().toISOString().slice(0, 10)} -->\n${gone.join('\n')}\n`);
    io.say('MIGRATED', `CLAUDE.md: ${gone.filter(l => l.startsWith('## ')).length} kit section(s) now in .claude/rules/kit.md${kim.length ? `, ${kim.filter(l => !l.startsWith('### ')).length} line(s) of yours kept under "## Kept from the old kit sections"` : ''} (old text in ${saved})`);
  } },

  { id: 'claude-md-commands', legacy: true, run(io) { // CLAUDE.md and notes name the v6 scripts: CLI commands, no ratchet
    for (const rel of ['CLAUDE.md', ...io.list('.claude/memory').filter(f => f.endsWith('.md')).map(f => `.claude/memory/${f}`)]) {
      if (!io.exists(rel)) continue;
      const text = io.read(rel), next = dropRatchet(rewriteScripts(text));
      if (next !== text) { io.write(rel, next); io.say('MIGRATED', `${rel}: v6 script commands -> node .claude/kit/kit.mjs`); }
    }
  } },
];
