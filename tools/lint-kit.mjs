#!/usr/bin/env node
// Lint for the kit repo itself (CI runs it): fails when the kit drifts from its own rules.
//   1. kit/.claude/kit/manifest.json is up to date, and VERSION equals its version
//   2. no Markdown line over 300 characters
//   3. no file over its byte cap (CAPS below)
//   4. every skill's description (the setup skill's too) is at most 250 bytes and no skill sets model: (models live on agents)
//   5. no AI attribution line (Co-Authored-By Claude, Claude-Session, "Generated with Claude Code") in any kit file
//   6. GUIDE.md's kit.json table matches kit.schema.json and defaults.json (tools/gen-guide.mjs)
//   8. one source for numbers: the version (VERSION), a default (defaults.json) and an unlock or session-lock lifetime
//      (hooks/unlock.mjs LIFE) are never retold elsewhere; a lifetime written in prose must equal LIFE; no test counts in docs
//   9. rules/kit.md's Always / Ask first / Never block matches merge/settings.json and danger.mjs (tools/gen-policy.mjs)
//   7. tools/kit.mjs and tools/migrate.mjs never read as a push or an unlock to v6.9's guard, which reads those scripts on the first update
// Exit 0 = clean, 1 = findings, 2 = could not run.
import { readFileSync, readdirSync, statSync, realpathSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { KIT, MANIFEST, manifestText } from './gen-manifest.mjs';
import { GUIDE, guideText } from './gen-guide.mjs';
import { RULES, rulesText } from './gen-policy.mjs';
import { LIFE } from '../kit/.claude/hooks/unlock.mjs';

const LINE_MAX = 300;
const DESC_MAX = 250;
// Byte caps, first match wins. The prose the model reads has the v7 budget (KB = 1024 B); code caps stop growth.
const K = n => Math.floor(n * 1024);
const CAPS = [
  [/^kit\/\.claude\/skills\/deliver\/SKILL\.md$/, K(10)],
  [/^kit\/\.claude\/skills\/deliver\//, K(4)],
  [/^kit\/\.claude\/skills\/feature\/SKILL\.md$/, K(8)],
  [/^kit\/\.claude\/skills\/kit-review\/SKILL\.md$/, K(5)],
  [/^kit\/\.claude\/skills\/maintain-verification-skill\/SKILL\.md$/, K(2)],
  [/^kit\/\.claude\/skills\/reflect\/SKILL\.md$/, K(1.5)],
  [/^kit\/\.claude\/skills\/report\/SKILL\.md$/, K(1)],
  [/^kit\/\.claude\/skills\//, K(3)], // feature's map.md and autogrill.md, fix, mutation-testing, webperf, create-verification-skill
  [/^kit\/\.claude\/agents\/worker\.md$/, K(3)],
  [/^kit\/\.claude\/agents\/worker-deep\.md$/, K(0.6)],
  [/^kit\/\.claude\/agents\/doubter\.md$/, K(2)],
  [/^kit\/\.claude\/agents\//, K(1)],
  [/^kit\/\.claude\/rules\/kit-supabase\.md$/, K(3)], // + the migration path through CI (v7.5)
  [/^kit\/\.claude\/rules\/kit\.md$/, K(5.25)], // + the generated Always / Ask first / Never policy (v7.5, Kim's pick); when the kit fails (failure reports, Kim, Dec 31)
  [/^kit\/\.claude\/rules\//, K(2.5)],
  [/^templates\/CLAUDE\.md$/, K(3)],
  [/^templates\/REVIEW\.md$/, K(2)],
  [/^templates\/health\.md$/, K(1.5)],
  [/^kit\/\.claude\/kit\/GUIDE\.md$/, K(18.25)], // + section 11, build marks (Kim, Dec 29); the one gate and the migration path (v7.5); failure reports (Kim, Dec 31)
  // Code: the sizes after the v7 trim plus about 5% (raise a cap only with a reason in the commit message).
  [/^kit\/\.claude\/hooks\/guard\.mjs$/, 46400], // v7.5: the one gate, cloud work branch, rm chains (4 checks removed)
  [/^kit\/\.claude\/hooks\//, 10200],
  [/^kit\/\.claude\/kit\/cmd\/deps\.mjs$/, 24000],
  [/^kit\/\.claude\/kit\/cmd\/run\.mjs$/, 25300],
  [/^kit\/\.claude\/kit\/cmd\/mutate\.mjs$/, 19500],
  [/^kit\/\.claude\/kit\/cmd\/doctor\.mjs$/, 14400], // v7.5: the one-gate check
  [/^kit\/\.claude\/kit\/cmd\//, 13500],
  [/^kit\/\.claude\/kit\/(lib|stacks)\.mjs$/, 14000],
  [/^kit\/\.claude\/kit\/manifest\.json$/, 8000], // generated: grows by a line per kit file
  [/^kit\/\.claude\/kit\/kit\.schema\.json$/, 7000], // every key's description (the guide's table text) lives here; + marks (Dec 29), deploy (v7.5)
  [/^kit\/\.claude\/kit\/danger\.mjs$/, 7600], // v7.5: gate flags, labels, GATED_GROUPS and the GitHub API entry
  [/^kit\/\.claude\/kit\//, 5200], // kit.mjs, defaults.json
  [/^tools\/kit\.mjs$/, 20200], // v7.5: the settings entries the one gate dropped (REMOVED); a failure report when install or update crashes
  [/^tools\/migrate\.mjs$/, 13400], // V6_LINES (the v6 template's line hashes) and the CLAUDE.md migrations (+ v7.5's production line)
  [/^tools\/lint-kit\.mjs$/, 12300], // rules 7 and 8 (v6.9's guard heuristic, one source for numbers); rule 9 (the policy block, v7.5)
  [/^tools\/.*\.mjs$/, 9800],
  [/^kit\//, 35000],
  [/^SKILL\.md$/, K(13.5)], // + the ownership question and the marks lines (Kim, Dec 29); the database steps (v7.5)
  [/^README\.md$/, K(6)], // both install ways, Kim's one-time hands-free setup and the install and update flows (Kim, Dec 29)
  [/^INSTALL\.md$/, K(7)], // what an agent reads to install the kit, with the steps for Claude Code's sandbox
  [/^CHANGELOG\.md$/, K(5)], // the v7.0 entry is about 3 KB; older versions get one line each
  [/^test\//, 80000],
  [/./, 30000],
];
const TOTAL_KIT_MAX = 412000; // everything copied into an app repo: measured size (Dec 22: 323.7 KB) + 5%, + 2 KB for v7.1's other-agent push block, + 18 KB for build marks (Kim, Dec 29), + 0.5 KB for the guard's sandbox --write rule, + 36.5 KB for v7.5 (the one gate, the generated policy, db, health, decide, guard-stats, docs), + 15 KB for failure reports (bug, Kim, Dec 31). Spec aim 250 KB: not met
const AI_TRAILER = [/^\s*co-authored-by:.*(anthropic\.com|\bclaude\b)/i, /^\s*claude-session:/i, /^\s*(\S+\s+)?generated with \[?claude code/i, /^\s*https:\/\/claude\.ai\/code\/session_/i];

// v6.9's guard (codeRisk) on a script it is asked to run: the reasons it would block it, [] when it would not.
export function oldGuardHits(code) {
  const hits = [];
  if (/\.config[\\/]+project-setup-kit\b|\bunlock\.key\b|\bKIT_UNLOCK_DIR\b/i.test(code)) hits.push('names the unlock key');
  if (/\bCLAUDECODE\b/.test(code)) hits.push('names CLAUDECODE');
  if (/\bgit\b/.test(code) && /\bgit\b[\s\S]{0,120}?\bpush\b|['"`]push['"`]/.test(code)) hits.push('reads as a push');
  return hits;
}

// Rule 8 for one file: the reasons it retells a number that has a home elsewhere.
export function oneSourceHits(rel, text, { version, defaults, life }) {
  const hits = [], code = /\.(m?js|json)$/.test(rel), md = rel.endsWith('.md');
  if (/^(test|bench)\//.test(rel)) return hits;
  const leaves = [], walk = o => { for (const [k, v] of Object.entries(o)) typeof v === 'number' ? leaves.push([k, v]) : v && typeof v === 'object' && !Array.isArray(v) && walk(v); };
  walk(defaults);
  const esc = x => String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const lifeRe = new RegExp(`(authorizeAt|setupAt)\\b[^\\n]{0,40}\\b(${life.authorizeMin}|${life.setupMin})\\b|\\b${life.sessionMin / 60}\\s*\\*\\s*60\\s*\\*\\s*60\\s*\\*\\s*1000\\b|\\b${life.authorizeMin}\\s*\\*\\s*60\\s*\\*\\s*1000\\b`);
  const hours = new Set([life.setupMin / 60, life.sessionMin / 60]);
  text.split('\n').forEach((raw, i) => {
    const l = code ? raw.replace(/(^|\s)\/\/.*$/, '') : raw, at = `${rel}:${i + 1}`;
    if (!/^(VERSION|CHANGELOG\.md|kit\/\.claude\/kit\/manifest\.json)$/.test(rel) && new RegExp(`(^|[^\\w.])v?${esc(version)}(?![\\w.])`).test(l) && !/cmpVersion\(/.test(l))
      hits.push(`${at}: the version ${version} (one source: VERSION)`);
    if (code && !rel.endsWith('defaults.json')) for (const [k, v] of leaves)
      if (new RegExp(`["']?\\b${k}\\b["']?\\s*:\\s*${v}\\b|\\b${k}\\b\\s*(\\|\\||\\?\\?)\\s*${v}\\b`).test(l)) hits.push(`${at}: ${k} ${v} (one source: defaults.json)`);
    if (code && rel !== 'kit/.claude/hooks/unlock.mjs' && lifeRe.test(l)) hits.push(`${at}: an unlock or session lifetime (one source: hooks/unlock.mjs LIFE)`);
    if (md && /\b\d+\/\d+ (tests? )?pass|\b\d{2,} (unit |guard |hook )?(tests|cases)\b/i.test(l)) hits.push(`${at}: a test count (it goes stale; CI shows the real one)`);
    if (md && /authori[sz]e|project-setup|session/i.test(l)) {
      for (const m of l.matchAll(/\b(\d+) (minutes?|hours?)\b/g)) {
        const n = Number(m[1]), ok = m[2].startsWith('minute') ? n === life.authorizeMin : hours.has(n);
        if (!ok) hits.push(`${at}: "${m[0]}" is no lifetime in hooks/unlock.mjs LIFE (one source)`);
      }
    }
  });
  return hits;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) main(); // real path: a Mac's /var

function main() {
  const findings = [];
  const skipDir = /(^|\/)(\.git|node_modules)$|^bench\/(runs|results|seed\/package-lock\.json)$/; // bench/seed: own node_modules, generated lockfile
  const walk = dir => readdirSync(dir).flatMap(n => {
    const p = join(dir, n), rel = relative(KIT, p).split(sep).join('/');
    return skipDir.test(rel) ? [] : statSync(p).isDirectory() ? walk(p) : [rel];
  });
  const files = walk(KIT).sort();

  // 1. Manifest and version.
  let manifest = '';
  try { manifest = readFileSync(join(KIT, 'kit', MANIFEST), 'utf8'); } catch {}
  if (manifest !== manifestText()) findings.push(`kit/${MANIFEST}: out of date (run node tools/gen-manifest.mjs)`);
  const version = readFileSync(join(KIT, 'VERSION'), 'utf8').trim();
  try { if (JSON.parse(manifest).version !== version) findings.push(`VERSION ${version} differs from the manifest's version`); } catch {}

  const defaults = JSON.parse(readFileSync(join(KIT, 'kit/.claude/kit/defaults.json'), 'utf8'));
  let kitBytes = 0;
  for (const rel of files) {
    const buf = readFileSync(join(KIT, rel));
    if (rel.startsWith('kit/')) kitBytes += buf.length;
    // 3. Byte caps.
    const cap = CAPS.find(([re]) => re.test(rel))[1];
    if (buf.length > cap) findings.push(`${rel}: ${buf.length} bytes, over its cap of ${cap}`);
    if (buf.includes(0)) continue; // binary
    const text = buf.toString('utf8');
    // 2. Markdown line length.
    if (rel.endsWith('.md')) {
      const long = text.split('\n').map((l, i) => [i + 1, l.length]).filter(([, n]) => n > LINE_MAX);
      if (long.length) findings.push(`${rel}: ${long.length} line(s) over ${LINE_MAX} characters (first: line ${long[0][0]}, ${long[0][1]})`);
    }
    // 4. Skill frontmatter.
    if (/^(kit\/\.claude\/skills\/[^/]+\/)?SKILL\.md$/.test(rel)) {
      const fm = (text.match(/^---\n([\s\S]*?)\n---/) || [])[1] || '';
      const desc = (fm.match(/^description:\s*(.*)$/m) || [])[1] || '';
      if (!desc) findings.push(`${rel}: no description`);
      else if (Buffer.byteLength(desc) > DESC_MAX) findings.push(`${rel}: description is ${Buffer.byteLength(desc)} bytes, over ${DESC_MAX}`);
      if (/^model:/m.test(fm)) findings.push(`${rel}: sets model: (models live on the agents)`);
    }
    // 8. One source for numbers.
  findings.push(...oneSourceHits(rel, text, { version, defaults, life: LIFE }));
  // 7. What v6.9's guard would block in the updater.
    if (/^tools\/(kit|migrate|move)\.mjs$/.test(rel)) for (const h of oldGuardHits(text)) findings.push(`${rel}: ${h} to v6.9's guard, which then blocks the first update`);
    // 5. AI attribution lines (the tests may hold samples; they are not kit files).
    if (!rel.startsWith('test/'))
      text.split('\n').forEach((l, i) => { if (AI_TRAILER.some(re => re.test(l))) findings.push(`${rel}:${i + 1}: AI attribution line`); });
  }
  // 6. The guide's generated table.
  try { if (readFileSync(GUIDE, 'utf8') !== guideText()) findings.push('kit/.claude/kit/GUIDE.md: kit.json table out of date (run node tools/gen-manifest.mjs)'); }
  catch (e) { findings.push(String(e.message || e)); }
  // 9. The policy block in rules/kit.md says what settings.json and danger.mjs enforce.
  try { if (readFileSync(RULES, 'utf8') !== rulesText()) findings.push('kit/.claude/rules/kit.md: policy block out of date (run node tools/gen-manifest.mjs)'); }
  catch (e) { findings.push(String(e.message || e)); }
  if (kitBytes > TOTAL_KIT_MAX) findings.push(`kit/: ${kitBytes} bytes in all, over ${TOTAL_KIT_MAX}`);

  for (const f of findings) console.log(`FAIL ${f}`);
  console.log(findings.length ? `lint-kit: ${findings.length} finding(s)` : `lint-kit: clean (${files.length} files, kit/ ${kitBytes} bytes)`);
  process.exit(findings.length ? 1 : 0);
}
