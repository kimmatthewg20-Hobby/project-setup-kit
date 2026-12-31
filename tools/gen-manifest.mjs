#!/usr/bin/env node
// Writes kit/.claude/kit/manifest.json: the kit version and a sha256 for every file the installer copies into a repo.
// The installer and the updater use it to see what changed and which old kit files to delete; lint-kit checks it is fresh.
//   node tools/gen-manifest.mjs           write it
//   node tools/gen-manifest.mjs --check   exit 1 if it is out of date (writes nothing)
import { readFileSync, writeFileSync, readdirSync, statSync, realpathSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { GUIDE, guideText } from './gen-guide.mjs';
import { RULES, rulesText } from './gen-policy.mjs';

export const KIT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const MANIFEST = '.claude/kit/manifest.json';
// Installed once, then the repo's own (never overwritten, never reported as changed).
export const KEEP = ['.claude/learned-checks.json'];

const walk = dir => readdirSync(dir).flatMap(n => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
export function buildManifest() {
  const src = join(KIT, 'kit');
  const files = {};
  for (const p of walk(src).sort()) {
    const rel = relative(src, p).split(sep).join('/');
    if (rel === MANIFEST) continue;
    files[rel] = createHash('sha256').update(readFileSync(p)).digest('hex');
  }
  return { version: readFileSync(join(KIT, 'VERSION'), 'utf8').trim(), keep: KEEP, hooks: kitHooks(), files };
}
// The kit's hooks per settings event (from merge/settings.json), so doctor can check them in a repo with no KIT clone.
function kitHooks() {
  const s = JSON.parse(readFileSync(join(KIT, 'merge', 'settings.json'), 'utf8'));
  const name = c => (String(c || '').match(/run\.sh"?\s+([\w.-]+\.mjs)/) || [])[1];
  const out = {};
  const add = (ev, n) => { if (n && !(out[ev] ||= []).includes(n)) out[ev].push(n); };
  for (const [ev, entries] of Object.entries(s.hooks || {})) for (const e of entries) for (const h of e.hooks || []) add(ev, name(h.command));
  if (s.statusLine) add('statusLine', name(s.statusLine.command));
  return out;
}
export const manifestText = () => `${JSON.stringify(buildManifest(), null, 2)}\n`;

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) { // real path: a Mac's /var
  const file = join(KIT, 'kit', MANIFEST);
  let now = '';
  try { now = readFileSync(file, 'utf8'); } catch {}
  let want = manifestText();
  if (process.argv.includes('--check')) {
    console.log(now === want ? 'manifest: up to date' : 'manifest: OUT OF DATE (run node tools/gen-manifest.mjs)');
    process.exit(now === want ? 0 : 1);
  }
  const guide = guideText(); // the guide's kit.json table first: the guide is a kit file, so its hash is in the manifest
  if (readFileSync(GUIDE, 'utf8') !== guide) { writeFileSync(GUIDE, guide); console.log('guide: kit.json key table written'); }
  const rules = rulesText(); // the policy block in rules/kit.md (from settings.json and danger.mjs), for the same reason
  if (readFileSync(RULES, 'utf8') !== rules) { writeFileSync(RULES, rules); console.log('policy: written in kit/.claude/rules/kit.md'); }
  want = manifestText();
  if (now !== want) writeFileSync(file, want);
  console.log(`manifest: ${Object.keys(JSON.parse(want).files).length} files, v${JSON.parse(want).version}${now === want ? ' (unchanged)' : ' (written)'}`);
}
