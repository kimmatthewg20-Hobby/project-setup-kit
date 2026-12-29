// Build marks: who owns the app, a build ID and canary words in each web build, a signed dated proof, a search for copies.
//   node .claude/kit/kit.mjs marks <sub>, where <sub> is one of:
//   marks init             LICENSE (web app: TERMS.md, robots.txt) from kit.json marks; never overwrites
//   marks key              make the marks key (Kim, once per machine, in his own terminal)
//   marks stamp [dir...] [--for <office>]   stamp a build (package.json postbuild); never fails it
//   marks sign [--dir d] [--out d]   signed, dated proof of HEAD's source (Kim's Mac, a release)
//   marks verify <path>... is a found copy one of these builds?
//   marks find [--commits N]  GitHub code search for recent builds' canary words (report only)
// ID and words come from the commit and the key (KIT_MARKS_KEY, else <KIT_MARKS_HOME or ~/.config/kit-marks>/key), so no list is
// needed to check them. No key: the ID only. Ownership is Kim's answer at setup: a reading, not legal advice.
import { readFileSync, writeFileSync, appendFileSync, existsSync, mkdirSync, readdirSync, statSync, lstatSync, chmodSync } from 'node:fs';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join, basename } from 'node:path';
import { parseArgs, readJson, readText, git, settings } from '../lib.mjs';
import { robots, license, terms } from '../marks-text.mjs';

const HOME = () => process.env.KIT_MARKS_HOME || join(homedir(), '.config', 'kit-marks');
const key = () => (process.env.KIT_MARKS_KEY || readText(join(HOME(), 'key'))).trim();
const hmac = (k, s) => createHmac('sha256', k).update(s).digest();
const sha = () => (process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA || git(['rev-parse', 'HEAD']) || '').trim();
const CON = 'bdfgklmnprstvz', VOW = 'aeiou';

// PREFIX-sha7[.office]-tag6: tag6 is the key's mark on the rest, so a found ID proves the build (no key: no tag).
export function buildId(prefix, commit, k, office = '') {
  const base = `${prefix}-${String(commit || '0000000').slice(0, 7)}${office ? `.${office}` : ''}`;
  return k ? `${base}-${hmac(k, base).toString('hex').slice(0, 6)}` : base;
}
// Three made-up words per build (HTML, JS, CSS), each ten letters, from the key and the ID.
export const canaries = (k, id) => [0, 1, 2].map(i => [...hmac(k, `${id}#${i}`).subarray(0, 5)]
  .map(b => CON[b % CON.length] + VOW[Math.floor(b / CON.length) % VOW.length]).join(''));
export const ID_RE = /\b([A-Z0-9]{2,8})-([0-9a-f]{7})(?:\.([a-z0-9]{1,24}))?(?:-([0-9a-f]{6}))?\b/g;

const prefixOf = m => m.prefix || (String(m.holder || '').match(/\b[A-Za-z]/g) || []).join('').toUpperCase().slice(0, 4).padEnd(2, 'X');
const webApp = () => /"(next|vite|react|vue|svelte|astro|nuxt|@sveltejs\/kit|@remix-run\/[\w-]+)"\s*:/.test(readText('package.json')) || existsSync('index.html');
const walk = dir => { try { return readdirSync(dir).flatMap(n => { const p = join(dir, n), st = lstatSync(p); return n === 'node_modules' || st.isSymbolicLink() ? [] : st.isDirectory() ? walk(p) : [p]; }); } catch { return []; } };
const LICENSES = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'COPYING'];
// A stamp goes before a trailing source map line, which stays last.
const MAP = /(\n\/[/*]# sourceMappingURL=[^\n]*\n?)$/;
const OUT = ['dist', 'build', 'out', '.next/static'];

export async function main(argv) {
  const args = parseArgs(argv, { values: ['--for', '--dir', '--out', '--commits'] });
  const [sub, ...rest] = args._;
  const m = settings('marks').value.marks || {};
  const prefix = prefixOf(m), k = key();
  const say = s => console.log(`marks: ${s}`);

  if (sub === 'key') {
    const f = join(HOME(), 'key');
    if (existsSync(f)) { say(`a key is already at ${f} (never replaced: old builds need it)`); return 0; }
    try { mkdirSync(HOME(), { recursive: true }); writeFileSync(f, `${randomBytes(32).toString('hex')}\n`, { mode: 0o600 }); chmodSync(f, 0o600); }
    catch (e) { say(`could not write ${f} (${e.code}): run this in your own terminal, not in a sandboxed session`); return 1; }
    say(`key made at ${f}. Back it up in your password manager; losing it loses the check of old builds.`);
    say(`builds on Vercel: vercel env add KIT_MARKS_KEY production < ${f}`);
    return 0;
  }

  if (sub === 'init') {
    if (!['self', 'employer'].includes(m.owner) || !m.holder) { say('set "marks": {"owner": "self"|"employer", "holder": "<name>"} in .claude/kit.json (/project-setup asks)'); return 1; }
    const author = readJson('.claude/identity.json').name || m.holder, web = webApp(), wrote = [];
    const put = (rel, text) => { if (existsSync(rel)) return say(`${rel} exists: kept as is`); mkdirSync(join(rel, '..'), { recursive: true }); writeFileSync(rel, text); wrote.push(rel); };
    const lic = LICENSES.find(existsSync);
    lic ? say(`${lic} exists: kept as is`) : put('LICENSE', license(m, author, new Date().getFullYear()));
    if (web) {
      put('TERMS.md', terms(m.holder));
      const own = ['public/robots.txt', 'static/robots.txt', 'app/robots.ts', 'app/robots.js', 'src/app/robots.ts', 'src/app/robots.js'].find(existsSync);
      if (m.ai !== 'off') own ? say(`${own} exists: add these rules to it:\n${robots(m.ai)}`) : put(existsSync('static') ? 'static/robots.txt' : 'public/robots.txt', robots(m.ai));
    }
    say(wrote.length ? `wrote ${wrote.join(', ')}` : 'nothing to write');
    say(`owner: ${m.owner === 'self' ? 'yours' : m.holder} (Kim's answer at setup; a reading, not legal advice)`);
    say(`footer or About line: ${m.owner === 'self' ? `© ${new Date().getFullYear()} ${m.holder}. All rights reserved.` : `Made for ${m.holder}.`}`);
    if (web && m.ai !== 'off') {
      say('headers on every page: tdm-reservation: 1 and X-Robots-Tag: noai, noimageai (vercel.json "headers", or _headers on Cloudflare Pages)');
      say(`Vercel firewall (Kim runs): vercel firewall managed-rulesets update ai-bots --group ai-crawlers --action deny --yes${m.ai === 'all'
        ? ' && vercel firewall managed-rulesets update ai-bots --group ai-assistants --action deny --yes' : ''} && vercel firewall publish`);
      say('Cloudflare-hosted instead: Security > Bots > Block AI bots (one or the other per site)');
      say('postbuild: "node .claude/kit/kit.mjs marks stamp" in package.json scripts stamps every build');
    }
    return 0;
  }

  if (sub === 'stamp') {
    const office = String(args.values['--for'] || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24);
    const commit = sha(), id = buildId(prefix, commit, k, office), w = k ? canaries(k, id) : [];
    const dirs = rest.length ? rest : (m.out || []).length ? m.out : OUT.filter(existsSync);
    if (!dirs.length) { say(`no build folder (${OUT.join(', ')}): set marks.out in .claude/kit.json`); return 0; }
    const files = dirs.flatMap(walk).filter(f => /\.(html?|m?js|cjs|css)$/.test(f) && statSync(f).size < 8e6);
    const sri = files.some(f => /\.html?$/.test(f) && /\sintegrity=["']sha/.test(readText(f))); // a changed script would fail its hash
    if (sri) say('WARN the HTML pins script hashes (integrity=): only HTML is stamped');
    let n = 0;
    for (const f of files) try {
      const t = readFileSync(f, 'utf8');
      let out = null;
      if (/\.html?$/.test(f)) {
        const clean = t.replace(/<meta name="build" content="[^"]*">/g, '');
        if (/<head(\s[^>]*)?>/i.test(clean)) out = clean.replace(/<head(\s[^>]*)?>/i, h => `${h}<meta name="build" content="${[id, w[0]].filter(Boolean).join(' ')}">`);
      } else if (!sri) {
        const body = t.replace(/\n\/\*! build:[^*]*\*\/(\n$)?(?=(\n\/[/*]# sourceMappingURL=[^\n]*\n?)?$)/, ''), map = (body.match(MAP) || [''])[0];
        out = `${body.slice(0, body.length - map.length)}\n/*! build:${[id, /css$/.test(f) ? w[2] : w[1]].filter(Boolean).join(' ')} */${map ? map : '\n'}`;
      }
      if (out && out !== t) { writeFileSync(f, out); n++; }
    } catch (e) { say(`WARN ${f} not stamped (${e.code || e.message})`); }
    say(`${n} file(s) in ${dirs.join(', ')} carry ${id}`);
    if (!k) say('WARN no marks key: build ID only (marks key; on Vercel the KIT_MARKS_KEY variable)');
    if (!commit) say('WARN no commit found: the ID uses 0000000');
    try { mkdirSync(HOME(), { recursive: true }); appendFileSync(join(HOME(), 'ledger.tsv'), `${new Date().toISOString()}\t${id}\t${commit}\t${office}\t${basename(process.cwd())}\n`); }
    catch { if (office) say(`WARN ledger not written (${HOME()}): note that ${id} went to ${office}`); }
    return 0;
  }

  if (sub === 'sign') {
    const commit = sha();
    const tar = spawnSync('git', ['archive', '--format=tar', 'HEAD'], { maxBuffer: 1 << 30 });
    if (!commit || tar.status !== 0) { say('needs a git repo with a commit'); return 2; }
    const tag = (git(['describe', '--exact-match', '--tags', 'HEAD']) || '').trim();
    const files = args.values['--dir'] ? walk(args.values['--dir']).sort().map(f => `${createHash('sha256').update(readFileSync(f)).digest('hex')}  ${f}`) : [];
    const remote = (git(['remote', 'get-url', 'origin']) || '').trim().replace(/\/\/[^@/]+@/, '//');
    const body = [`kit-marks proof v1`, `repo ${remote}`, `commit ${commit}`, `tag ${tag || '(none)'}`, `build ${buildId(prefix, commit, k)}`,
      `source-tar-sha256 ${createHash('sha256').update(tar.stdout).digest('hex')}`, `made ${new Date().toISOString()}`, ...files].join('\n');
    const dir = args.values['--out'] || join(HOME(), 'proofs'), file = join(dir, `${basename(process.cwd())}-${commit.slice(0, 7)}.txt`);
    try { mkdirSync(dir, { recursive: true }); writeFileSync(file, `${body}\n`); }
    catch (e) { say(`could not write ${dir} (${e.code}): run it in your own terminal, or --out <folder outside the repo>`); return 1; }
    say(`proof: ${file}`);
    const sk = (git(['config', 'user.signingkey']) || '').trim();
    if (!sk || (git(['config', 'gpg.format']) || '').trim() !== 'ssh') say('WARN no SSH signing key in git config (user.signingkey, gpg.format ssh): proof not signed');
    else {
      const s = spawnSync('ssh-keygen', ['-Y', 'sign', '-f', sk.replace(/^~/, homedir()), '-n', 'kit-marks', file], { encoding: 'utf8' });
      say(s.status === 0 ? `signed: ${file}.sig` : `WARN not signed: ${s.error ? 'ssh-keygen not found' : String(s.stderr).trim().split('\n')[0]}`);
    }
    const ots = spawnSync('ots', ['stamp', file], { encoding: 'utf8' });
    say(ots.status === 0 ? `dated: ${file}.ots (OpenTimestamps; ots upgrade later finishes it)` : `WARN no date proof: OpenTimestamps client ${ots.error ? 'not found (Kim: pip install opentimestamps-client)' : 'failed'}`);
    if (!tag) say('INFO no tag on HEAD: sign at a release tag (git tag -s)');
    return 0;
  }

  const recent = () => (git(['log', `-n${Number(args.values['--commits']) || 20}`, '--format=%H']) || '').split('\n').filter(Boolean);

  if (sub === 'verify') {
    if (!rest.length) { say('give the found file or folder'); return 2; }
    const text = rest.flatMap(p => (existsSync(p) && statSync(p).isDirectory() ? walk(p) : [p])).map(readText).join('\n');
    let hits = 0;
    for (const [id, p, c, o, tag] of new Map([...text.matchAll(ID_RE)].map(x => [x[0], x])).values()) {
      if (!tag) { say(`${id}: a build ID with no key mark (proves nothing alone)`); continue; }
      const ok = k && buildId(p, c, k, o || '') === id;
      if (ok) hits++;
      say(`${id}: ${ok ? `GENUINE, commit ${c}${o ? `, made for ${o}` : ''}` : 'not made with this key'}`);
    }
    if (k) for (const c of recent()) for (const w of canaries(k, buildId(prefix, c, k)))
      if (text.includes(w)) { hits++; say(`canary word ${w}: build of commit ${c.slice(0, 7)}`); }
    say(hits ? `${hits} mark(s) match` : 'no mark matches');
    return hits ? 0 : 1;
  }

  if (sub === 'find') {
    if (!k) { say('needs the marks key'); return 2; }
    const owner = ((git(['remote', 'get-url', 'origin']) || '').match(/github\.com[:/]([^/]+)\//) || [])[1] || '';
    const found = [];
    for (const c of recent()) {
      const w = canaries(k, buildId(prefix, c, k))[1];
      const r = spawnSync('gh', ['api', '-X', 'GET', 'search/code', '-f', `q=${w}`, '--jq', '.items[] | .repository.full_name + " " + .path'], { encoding: 'utf8' });
      if (r.error) { say('gh (GitHub CLI) not found'); return 2; }
      if (r.status !== 0) { say(`WARN search failed for ${c.slice(0, 7)}: ${String(r.stderr || r.error || '').trim().split('\n')[0]}`); continue; }
      for (const l of r.stdout.split('\n').filter(Boolean)) if (!owner || !l.startsWith(`${owner}/`)) found.push(`${l} (build of ${c.slice(0, 7)})`);
    }
    for (const f of found) say(`COPY? ${f}`);
    say(found.length ? `${found.length} possible copies: check by hand; a takedown is Kim's call` : 'none found (public GitHub code only)');
    return found.length ? 1 : 0;
  }

  say('usage: node .claude/kit/kit.mjs marks --help');
  return 2;
}
