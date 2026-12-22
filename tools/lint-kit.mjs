#!/usr/bin/env node
// Lint for the kit repo itself (CI runs it): fails when the kit drifts from its own rules.
//   1. kit/.claude/kit/manifest.json is up to date, and VERSION equals its version
//   2. no Markdown line over 300 characters (files still waiting for their rewrite are listed in PENDING below)
//   3. no file over its byte cap (CAPS below; step C tightens them)
//   4. every skill's description is at most 250 bytes and no skill sets model: (models live on the agents)
//   5. no AI attribution line (Co-Authored-By Claude, Claude-Session, "Generated with Claude Code") in any kit file
// Exit 0 = clean, 1 = findings, 2 = could not run.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { KIT, MANIFEST, manifestText } from './gen-manifest.mjs';

const LINE_MAX = 300;
const DESC_MAX = 250;
// Prose that predates the 300-character rule; each leaves this list when step C rewrites it (lint fails on a stale entry).
const PENDING = new Set(['SKILL.md', 'README.md', 'docs/update-notes.md', 'docs/audits/2026-12-v6.6-audit.md', 'kit/.claude/KIT-GUIDE.md']);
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
  [/^kit\/\.claude\/rules\/kit\.md$/, K(3)],
  [/^kit\/\.claude\/rules\//, K(2.5)],
  [/^templates\/CLAUDE\.md$/, K(3)],
  [/^templates\/REVIEW\.md$/, K(2)],
  [/^templates\/health\.md$/, K(1.5)],
  [/^kit\/\.claude\/hooks\/guard\.mjs$/, 34000],
  [/^kit\/\.claude\/hooks\//, 15000],
  [/^kit\/\.claude\/kit\/cmd\//, 25000],
  [/^kit\/\.claude\/kit\/(lib|stacks)\.mjs$/, 15000],
  [/^kit\/\.claude\/kit\//, 12000],
  [/^kit\//, 35000],
  [/^SKILL\.md$/, 60000],
  [/^test\//, 80000],
  [/./, 30000],
];
const TOTAL_KIT_MAX = 400000; // everything copied into an app repo (v6.9: 364 KB; the v7 budget is 200 KB)
const AI_TRAILER = [/^\s*co-authored-by:.*(anthropic\.com|\bclaude\b)/i, /^\s*claude-session:/i, /^\s*(\S+\s+)?generated with \[?claude code/i, /^\s*https:\/\/claude\.ai\/code\/session_/i];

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
    if (long.length && !PENDING.has(rel)) findings.push(`${rel}: ${long.length} line(s) over ${LINE_MAX} characters (first: line ${long[0][0]}, ${long[0][1]})`);
    if (!long.length && PENDING.has(rel)) findings.push(`${rel}: no line over ${LINE_MAX} now; remove it from PENDING in tools/lint-kit.mjs`);
  }
  // 4. Skill frontmatter.
  if (/^kit\/\.claude\/skills\/[^/]+\/SKILL\.md$/.test(rel)) {
    const fm = (text.match(/^---\n([\s\S]*?)\n---/) || [])[1] || '';
    const desc = (fm.match(/^description:\s*(.*)$/m) || [])[1] || '';
    if (!desc) findings.push(`${rel}: no description`);
    else if (Buffer.byteLength(desc) > DESC_MAX) findings.push(`${rel}: description is ${Buffer.byteLength(desc)} bytes, over ${DESC_MAX}`);
    if (/^model:/m.test(fm)) findings.push(`${rel}: sets model: (models live on the agents)`);
  }
  // 5. AI attribution lines (the tests may hold samples; they are not kit files).
  if (!rel.startsWith('test/'))
    text.split('\n').forEach((l, i) => { if (AI_TRAILER.some(re => re.test(l))) findings.push(`${rel}:${i + 1}: AI attribution line`); });
}
for (const p of PENDING) if (!files.includes(p)) findings.push(`${p}: listed in PENDING but missing`);
if (kitBytes > TOTAL_KIT_MAX) findings.push(`kit/: ${kitBytes} bytes in all, over ${TOTAL_KIT_MAX}`);

for (const f of findings) console.log(`FAIL ${f}`);
console.log(findings.length ? `lint-kit: ${findings.length} finding(s)` : `lint-kit: clean (${files.length} files, kit/ ${kitBytes} bytes, ${PENDING.size} prose files pending their rewrite)`);
process.exit(findings.length ? 1 : 0);
