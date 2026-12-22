#!/usr/bin/env node
// Lint for the kit repo itself (CI runs it): fails when the kit drifts from its own rules.
//   1. kit/.claude/kit/manifest.json is up to date, and VERSION equals its version
//   2. no Markdown line over 300 characters (files still waiting for their rewrite are listed in PENDING below)
//   3. no file over its byte cap (CAPS below; step C tightens them)
//   4. no AI attribution line (Co-Authored-By Claude, Claude-Session, "Generated with Claude Code") in any kit file
// Exit 0 = clean, 1 = findings, 2 = could not run.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { KIT, MANIFEST, manifestText } from './gen-manifest.mjs';

const LINE_MAX = 300;
// Prose that predates the 300-character rule; each leaves this list when step C rewrites it (lint fails on a stale entry).
const PENDING = new Set(['SKILL.md', 'README.md', 'docs/update-notes.md', 'docs/audits/2026-12-v6.6-audit.md', 'templates/CLAUDE.md', 'templates/REVIEW.md',
  'kit/.claude/KIT-GUIDE.md', 'kit/.claude/agents/worker.md', 'kit/.claude/agents/doubter.md',
  ...['feature', 'deliver', 'kit-review', 'fix', 'verify-ticket', 'mutation-testing', 'webperf', 'create-verification-skill', 'reflect', 'maintain-verification-skill']
    .map(s => `kit/.claude/skills/${s}/SKILL.md`)]);
// Byte caps, first match wins. Generous for now: they stop growth; step C sets the v7 budget.
const CAPS = [
  [/^kit\/\.claude\/hooks\/guard\.mjs$/, 34000],
  [/^kit\/\.claude\/hooks\//, 15000],
  [/^kit\/\.claude\/kit\/cmd\//, 25000],
  [/^kit\/\.claude\/kit\/(lib|stacks)\.mjs$/, 15000],
  [/^kit\/\.claude\/kit\//, 12000],
  [/^kit\/\.claude\/skills\//, 30000],
  [/^kit\/\.claude\/agents\//, 8000],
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
  // 4. AI attribution lines (the tests may hold samples; they are not kit files).
  if (!rel.startsWith('test/'))
    text.split('\n').forEach((l, i) => { if (AI_TRAILER.some(re => re.test(l))) findings.push(`${rel}:${i + 1}: AI attribution line`); });
}
for (const p of PENDING) if (!files.includes(p)) findings.push(`${p}: listed in PENDING but missing`);
if (kitBytes > TOTAL_KIT_MAX) findings.push(`kit/: ${kitBytes} bytes in all, over ${TOTAL_KIT_MAX}`);

for (const f of findings) console.log(`FAIL ${f}`);
console.log(findings.length ? `lint-kit: ${findings.length} finding(s)` : `lint-kit: clean (${files.length} files, kit/ ${kitBytes} bytes, ${PENDING.size} prose files pending their rewrite)`);
process.exit(findings.length ? 1 : 0);
