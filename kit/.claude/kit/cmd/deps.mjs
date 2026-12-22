// Dependency safety check (project-setup v6.2). Claude installs what the build needs without asking Kim, but a NEW package
// is checked first: is it real, widely used and not brand new (typo-squats usually are), what is its license, does it run
// install scripts. The guard refuses `npm i <new package>` (and cargo add, pip install, uv add, go get, npx ...) until this
// script passed it; pre-commit runs `--staged` so a package added by editing a manifest is caught too.
//   node .claude/kit/kit.mjs deps <npm|cargo|pypi|go> <name>... [--why "<reason>"]   check, remember PASS/WARN for 7 days
//   node .claude/kit/kit.mjs deps --staged       new dependencies in staged manifests (package.json, Cargo.toml, pyproject.toml,
//                                             requirements*.txt, go.mod) must pass; only enforced on Claude's commits
//   node .claude/kit/kit.mjs deps --list         what was checked (for the /deliver end report)
// FAIL = do not use it: pick a well-known package, or Kim adds it to .claude/kit.json "install": {"allowPackages": ["npm:x"]}.
// Network: curl (it follows the sandbox proxy). Offline = UNCHECKED, which counts as not passed.
import { writeFileSync, mkdirSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { exit, readJson, git as runGit, parseArgs, isClaude, settings } from '../lib.mjs';
import { STACKS, depsFor } from '../stacks.mjs';

const DAY_MS = 24 * 60 * 60 * 1000;

export async function main(argv) {
  const STATE = '.claude/state/deps-ok.json';
  const DAY = 24 * 60 * 60 * 1000;
  const UA = 'project-setup-kit dep-check';
  const cfg = settings('dep-check').value;
  const allowed = new Set(cfg.install.allowPackages.map(String));
  const args = parseArgs(argv, { values: ['--why'] });
  const why = String(args.values['--why'] || '');

  // Well-known names: a new package one letter away from one of these is treated as a typo or a squat.
  const POPULAR = {
    npm: 'react react-dom next vue svelte express axios lodash zod chalk commander dotenv typescript eslint prettier vitest jest playwright @playwright/test tailwindcss postcss autoprefixer webpack vite esbuild rollup uuid nanoid dayjs date-fns moment yup ajv jsonwebtoken bcrypt bcryptjs cors helmet morgan mongoose prisma @prisma/client drizzle-orm pg mysql2 redis ioredis socket.io ws node-fetch cross-env rimraf glob minimist yargs inquirer ora debug classnames clsx tslib rxjs immer zustand redux @reduxjs/toolkit swr @tanstack/react-query @supabase/supabase-js stripe openai @anthropic-ai/sdk sharp multer nodemailer husky lint-staged'.split(' '),
    cargo: 'serde serde_json tokio anyhow thiserror clap rand regex reqwest hyper axum actix-web chrono time log env_logger tracing tracing-subscriber futures async-trait itertools once_cell lazy_static rayon bytes uuid sqlx diesel tauri tempfile walkdir indicatif colored dirs toml'.split(' '),
    pypi: 'requests numpy pandas flask django fastapi pydantic sqlalchemy pytest httpx boto3 click typer rich scipy matplotlib pillow uvicorn gunicorn celery redis psycopg2 psycopg2-binary jinja2 pyyaml python-dotenv beautifulsoup4 lxml aiohttp openai anthropic ruff mypy black'.split(' '),
    go: [],
  };
  const COPYLEFT = /\b(A?GPL|SSPL|EUPL|OSL|CC-BY-SA|LGPL)/i;

  const curl = url => {
    const r = spawnSync('curl', ['-sS', '-L', '--max-time', '20', '-A', UA, '-w', '\n%{http_code}', url], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    if (r.error || r.status !== 0) return { code: 0, body: '' };
    const i = r.stdout.lastIndexOf('\n');
    return { code: Number(r.stdout.slice(i + 1)) || 0, body: r.stdout.slice(0, i) };
  };
  const getJson = url => { const r = curl(url); let data = null; try { data = JSON.parse(r.body); } catch {} return { code: r.code, data }; };
  const daysSince = t => (t ? Math.floor((Date.now() - new Date(t).getTime()) / DAY) : null);
  const dist = (a, b) => { // Levenshtein, small strings only
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
  };
  const norm = (eco, n) => (eco === 'pypi' ? n.toLowerCase().replace(/[-_.]+/g, '-') : eco === 'go' ? n : n.toLowerCase());

  function lookup(eco, name) {
    const facts = { exists: false, ageDays: null, versions: 0, downloads: null, license: '', installScripts: false, deprecated: false, offline: false };
    if (eco === 'npm') {
      const r = getJson(`https://registry.npmjs.org/${name.replace('/', '%2F')}`);
      if (!r.code) return { ...facts, offline: true };
      if (r.code === 404 || !r.data || !r.data.versions) return facts;
      const latest = (r.data['dist-tags'] || {}).latest, v = r.data.versions[latest] || {};
      Object.assign(facts, { exists: true, ageDays: daysSince((r.data.time || {}).created), versions: Object.keys(r.data.versions).length,
        license: String(v.license || r.data.license || ''), deprecated: !!v.deprecated,
        installScripts: !!(v.scripts && (v.scripts.preinstall || v.scripts.install || v.scripts.postinstall)) });
      const d = getJson(`https://api.npmjs.org/downloads/point/last-week/${name}`);
      if (d.code === 200 && d.data && typeof d.data.downloads === 'number') facts.downloads = { n: d.data.downloads, per: 'week', low: 500, warn: 5000 };
    } else if (eco === 'cargo') {
      const r = getJson(`https://crates.io/api/v1/crates/${name}`);
      if (!r.code) return { ...facts, offline: true };
      if (r.code === 404 || !r.data || !r.data.crate) return facts;
      const vs = r.data.versions || [];
      Object.assign(facts, { exists: true, ageDays: daysSince(r.data.crate.created_at), versions: vs.length,
        license: String((vs[0] || {}).license || ''), deprecated: vs.length > 0 && vs.every(x => x.yanked),
        downloads: { n: r.data.crate.recent_downloads ?? 0, per: '90 days', low: 1000, warn: 10000 } });
    } else if (eco === 'pypi') {
      const r = getJson(`https://pypi.org/pypi/${name}/json`);
      if (!r.code) return { ...facts, offline: true };
      if (r.code === 404 || !r.data || !r.data.info) return facts;
      const rel = r.data.releases || {};
      const first = Object.values(rel).flat().map(f => f.upload_time_iso_8601 || f.upload_time).filter(Boolean).sort()[0];
      const info = r.data.info, lic = info.license_expression || (info.license && info.license.length < 60 ? info.license : '')
        || (info.classifiers || []).filter(c => c.startsWith('License ::')).map(c => c.split('::').pop().trim()).join(', ');
      Object.assign(facts, { exists: true, ageDays: daysSince(first), versions: Object.keys(rel).length, license: String(lic || ''), deprecated: !!info.yanked });
    } else if (eco === 'go') {
      let mod = name.replace(/@.*$/, ''), r; // a package path: walk up to its module
      const esc = m => m.replace(/[A-Z]/g, c => `!${c.toLowerCase()}`);
      for (;;) {
        r = getJson(`https://proxy.golang.org/${esc(mod)}/@latest`);
        if (!r.code) return { ...facts, offline: true };
        if (r.code === 200 || !mod.includes('/')) break;
        mod = mod.slice(0, mod.lastIndexOf('/'));
      }
      if (r.code !== 200 || !r.data) return facts;
      const list = curl(`https://proxy.golang.org/${esc(mod)}/@v/list`).body.split('\n').filter(Boolean);
      Object.assign(facts, { exists: true, ageDays: null, versions: list.length, license: '(see the module)', module: mod, latestDays: daysSince(r.data.Time) });
    }
    return facts;
  }

  function judge(eco, name) {
    const key = `${eco}:${name}`;
    if (allowed.has(key)) return { verdict: 'PASS', notes: ['allowed by Kim (.claude/kit.json install.allowPackages)'] };
    const f = lookup(eco, name);
    if (f.offline) return { verdict: 'UNCHECKED', notes: ['registry not reachable (offline or blocked by the network rules)'] };
    if (!f.exists) return { verdict: 'FAIL', notes: [`no such ${eco} package (typo?)`] };
    const fail = [], warn = [];
    const established = f.downloads ? f.downloads.n >= f.downloads.warn : (f.ageDays ?? 0) >= 730 && f.versions >= 20;
    const near = name.length >= 4 && !POPULAR[eco].includes(norm(eco, name))
      && POPULAR[eco].find(p => Math.abs(p.length - name.length) <= 1 && dist(p, norm(eco, name)) === 1);
    if (near) (established ? warn : fail).push(`one letter away from the well-known "${near}"${established ? ': make sure this is the one you meant' : ': likely a typo or a squat'}`);
    if (f.deprecated) fail.push(eco === 'cargo' ? 'every version is yanked' : 'deprecated or yanked');
    if (f.ageDays !== null && f.ageDays < cfg.deps.minAgeDays) fail.push(`brand new (first published ${f.ageDays} days ago)`);
    if (f.downloads) {
      if (f.downloads.n < f.downloads.low) fail.push(`little used (${f.downloads.n} downloads per ${f.downloads.per})`);
      else if (f.downloads.n < f.downloads.warn) warn.push(`not widely used (${f.downloads.n} downloads per ${f.downloads.per})`);
    } else if (eco === 'go' ? f.versions < 2 && (f.latestDays ?? 0) < 180 : f.versions < 3 && (f.ageDays ?? 0) < 180) {
      fail.push(`young with few releases (${f.versions} versions${f.ageDays !== null ? `, ${f.ageDays} days old` : ''}) and no download numbers here`);
    }
    const info = !f.downloads && eco !== 'go' ? [`no download numbers here: judged by age (${f.ageDays ?? '?'} days) and ${f.versions} releases`] : [];
    if (!f.license) warn.push('no license stated');
    else if (COPYLEFT.test(f.license)) warn.push(`copyleft license (${f.license}): Kim decides before shipping`);
    if (f.installScripts) warn.push('runs an install script (preinstall/install/postinstall)');
    const notes = [...fail, ...warn, ...info, `license ${f.license || 'none'}`];
    return { verdict: fail.length ? 'FAIL' : warn.length ? 'WARN' : 'PASS', notes, module: f.module };
  }

  const state = readJson(STATE);
  const save = () => { try { mkdirSync('.claude/state', { recursive: true }); writeFileSync(STATE, JSON.stringify(state, null, 1)); } catch {} };
  const fresh = key => state[key] && /^(PASS|WARN)$/.test(state[key].verdict) && Date.now() - state[key].at < cfg.deps.cacheDays * DAY;
  const run = (eco, names, quiet) => {
    let bad = 0;
    for (const raw of names) {
      const name = raw.trim();
      if (!name) continue;
      const key = `${eco}:${name}`;
      const r = quiet && fresh(key) ? state[key] : judge(eco, name);
      if (/^(PASS|WARN)$/.test(r.verdict)) state[key] = { verdict: r.verdict, notes: r.notes, why: why || (state[key] || {}).why || '', at: (quiet && fresh(key)) ? state[key].at : Date.now() };
      else bad++;
      console.log(`dep-check: ${r.verdict.padEnd(9)} ${key}  ${r.notes.join('; ')}`);
    }
    save();
    return bad;
  };

  // New dependency names in a staged manifest, compared with HEAD. Manifests and their parsers: stacks.mjs.
  const show = (rev, f) => runGit(['show', `${rev}:${f}`]) || '';
  const depsOf = (file, text) => { const d = depsFor(file); return d ? d.parse(text).map(n => [d.eco, n]) : []; };

  if (argv[0] === '--list') {
    const rows = Object.entries(state).sort((a, b) => b[1].at - a[1].at);
    console.log(rows.length ? rows.map(([k, v]) => `${new Date(v.at).toISOString().slice(0, 10)} ${v.verdict.padEnd(4)} ${k}${v.why ? ` - ${v.why}` : ''}  (${(v.notes || []).join('; ')})`).join('\n') : 'dep-check: nothing checked yet');
    exit(0);
  }

  if (argv[0] === '--staged') {
    if (!isClaude()) exit(0); // Kim's own commits: his choice (Claude: its variables or a Claude Code parent process)
    const files = (runGit(['diff', '--cached', '--name-only', '--diff-filter=AM']) || '').split('\n')
      .filter(f => f && depsFor(f) && !/node_modules\//.test(f));
    const added = new Map();
    for (const f of files) {
      const before = new Set(depsOf(f, show('HEAD', f)).map(([e, n]) => `${e}:${n}`));
      for (const [e, n] of depsOf(f, show('', f))) if (!before.has(`${e}:${n}`)) added.set(`${e}:${n}`, [e, n]);
    }
    if (!added.size) exit(0);
    let bad = 0;
    for (const [, [e, n]] of added) bad += run(e, [n], true);
    if (bad) {
      console.log(`dep-check: commit refused: ${bad} new dependenc${bad === 1 ? 'y' : 'ies'} did not pass. Pick a well-known package, or Kim allows it in .claude/kit.json "install": {"allowPackages": [...]}.`);
      exit(1);
    }
    exit(0);
  }

  const eco = argv[0];
  const ECOS = STACKS.map(x => x.deps.eco);
  if (!ECOS.includes(eco)) {
    console.log('usage: node .claude/kit/kit.mjs deps <npm|cargo|pypi|go> <name>... [--why "<reason>"] | --staged | --list');
    exit(2);
  }
  const names = args._.slice(1);
  if (!names.length) { console.log('dep-check: name at least one package'); exit(2); }
  exit(run(eco, names, false) ? 1 : 0);
  return 0;
}

// The guard's install rule (hooks/guard.mjs calls it for every Bash command): what the build needs installs without asking,
// from the official sources only, nothing global, nothing piped into a shell, and a NEW package only after this check passed
// it (deps-ok.json, 7 days) or Kim allowed it. segs: the command's segments (quoted text emptied, wrappers removed), raw: the
// same before unwrapping, text: the whole command. Returns [rule id, message] for the first problem, or null.
const words = s => s.split(/\s+/).filter(Boolean);
const unq = a => a.replace(/^['"]|['"]$/g, '');
const SOURCE = 'pointing installs at another package source. Installs use the public registries (npm, crates.io, PyPI, the Go proxy, Homebrew core); Kim adds another source himself.';
const GLOBAL = 'a global install (it changes Kim\'s whole machine, outside the sandbox). Use npx/uvx, a dev dependency or `node .claude/kit/kit.mjs install-tool`; Kim installs global tools himself.';
export function installRisk({ segs, raw, text, root = '.', canPush = false, now = Date.now() }) {
  const no = (id, msg) => { throw Object.assign(new Error(msg), { rule: id }); };
  const readJson = f => { try { return JSON.parse(readFileSync(join(root, f), 'utf8')); } catch { return {}; } };
  try {
    const getter = '\\b(curl|wget|fetch|http|https|xh|iwr|irm|Invoke-WebRequest|Invoke-RestMethod)\\b';
    if (new RegExp(`${getter}[^;&\\n]*\\|\\s*(?:env\\s+(?:\\S+=\\S*\\s+)*)?(?:\\/\\S*\\/)?((ba|z|da|k|fi)?sh|python3?|node|perl|ruby|bun|deno|iex|Invoke-Expression)\\b`, 'i').test(text)
      || /\b(?:ba|z|da|k)?sh\b[^;&|\n]*(?:<\(\s*|\$\(\s*|`\s*)(?:curl|wget)\b/.test(text)
      || /\b(iex|Invoke-Expression)\b[^\n]*\b(irm|iwr|Invoke-RestMethod|Invoke-WebRequest|curl|wget)\b/i.test(text))
      no('curl-pipe-sh', 'running a downloaded script (curl | sh). Official installers: `node .claude/kit/kit.mjs install-tool <rustup|uv|bun|deno>`; anything else through its package manager.');
    const kitCfg = readJson('.claude/kit.json').install || {};
    const taps = new Set(['homebrew/core', 'homebrew/cask', 'supabase/tap', ...(kitCfg.brewTaps || [])].map(t => String(t).toLowerCase()));
    for (const s of raw)
      if (/(^|\s)(NPM_CONFIG_REGISTRY|npm_config_registry|YARN_NPM_REGISTRY_SERVER|PIP_INDEX_URL|PIP_EXTRA_INDEX_URL|PIP_FIND_LINKS|PIP_TRUSTED_HOST|UV_INDEX_URL|UV_EXTRA_INDEX_URL|UV_INDEX|UV_DEFAULT_INDEX|CARGO_REGISTRIES_\w+|CARGO_REGISTRY_\w+|GOPROXY|GOSUMDB|GONOSUMDB|GONOSUMCHECK|GOINSECURE|GOFLAGS|HOMEBREW_\w*(URL|DOMAIN|TAP)\w*)=/.test(s)) no('package-source', SOURCE);
    const VALUE_FLAGS = /^(--registry|--prefix|-w|--workspace|--filter|-F|--features|--tag|-C|--dir|--cwd|--save-prefix|--rename|-p|--package|--manifest-path|--vers|--version|--target|--root|--branch|--rev|--path|-r|--requirement|-c|--constraint|-e|--editable|--python|--index|--index-url|--extra-index-url|-i|-f|--find-links|--trusted-host|--from|--with|--group|-G|--optional|--source|--target-dir|--config|--call|--profile|--bin|--example|--jobs|-j)$/;
    const positional = rest => { const out = [], w = words(rest); for (let i = 0; i < w.length; i++) { const a = w[i]; if (a === '--') continue; if (a.startsWith('-')) { if (!a.includes('=') && VALUE_FLAGS.test(a)) i++; continue; } out.push(unq(a)); } return out; };
    const flagValues = (rest, re) => { const out = [], w = words(rest); for (let i = 0; i < w.length; i++) { const m = w[i].match(re); if (m) out.push(unq(m[2] !== undefined && m[2] !== '' ? m[2] : (w[++i] || ''))); } return out; };
    const LOCAL = /^(\.{1,2}(\/|$)|\/|~|file:|link:|workspace:|portal:)/;
    const npmName = spec => {
      if (/^npm:/.test(spec)) spec = spec.slice(4);
      if (LOCAL.test(spec)) return { local: true };
      if (/^[a-z+]+:|\.(tgz|tar\.gz)$|^[^@\s][^\s]*\/[^\s]*$/i.test(spec)) return { bad: spec };
      return { name: spec.startsWith('@') ? `@${spec.slice(1).split('@')[0]}` : spec.split('@')[0] };
    };
    const pyName = spec => {
      if (LOCAL.test(spec) || (/^[\w.-]+\.(whl|tar\.gz|zip)$/.test(spec) && !/:\/\//.test(spec))) return { local: true };
      if (/:\/\/|^git\+|@\s*(https?|git|file):/.test(spec)) return { bad: spec };
      const m = spec.match(/^[A-Za-z0-9][A-Za-z0-9._-]*/);
      return m ? { name: m[0] } : { local: true };
    };
    const installs = [];
    for (const s of segs) {
      let m;
      if ((m = s.match(/^brew\s+(\S+)(.*)$/))) {
        const sub = m[1], args = positional(m[2]);
        if (/^(upgrade|uninstall|remove|rm|untap|cleanup|autoremove)$/.test(sub)) no('brew-system', `brew ${sub} changes what is installed on Kim's whole Mac. Kim runs it himself.`);
        if (sub === 'tap' && (args.length > 1 || (args[0] && !taps.has(args[0].toLowerCase()))))
          no('package-source', `brew tap ${args.join(' ')}: only Homebrew core and the taps in .claude/kit.json "install": {"brewTaps": [...]}.`);
        if (/^(install|reinstall|fetch)$/.test(sub)) for (const a of args) {
          if (/:\/\/|\.rb$/.test(a)) no('package-source', 'brew install from a URL or a formula file. Only Homebrew core and allowed taps.');
          const parts = a.split('/');
          if (parts.length === 3 && !taps.has(parts.slice(0, 2).join('/').toLowerCase())) no('package-source', `brew install ${a}: a third-party tap. Only Homebrew core and the taps in .claude/kit.json "install": {"brewTaps": [...]}.`);
        }
        continue;
      }
      if (/^(npm|pnpm|yarn|bun|npx|bunx|pnpx)\b/.test(s)) {
        if (flagValues(s, /^--registry(=(.*))?$/).some(r => !/^(https?:\/\/)?registry\.(npmjs\.org|yarnpkg\.com)\/?$/.test(r))) no('package-source', SOURCE);
        if (/^(npm|pnpm|yarn)\s+config\s+set\s+(\S*registry|@[\w-]+:registry)\b/.test(s)) no('package-source', SOURCE);
        if (/^yarn\s+global\b|^(npm|pnpm|bun)\s+(i|install|add|in|isntall|link)\b.*\s(-g|--global)(\s|=|$)/.test(s)) no('global-install', GLOBAL);
      }
      if (/^(pip3?|python3?\s+-m\s+pip|uv|pipx|poetry|pdm)\b/.test(s) && (/\s(-i|--index-url|--extra-index-url|-f|--find-links|--trusted-host|--index|--default-index)(\s|=)/.test(` ${s} `) || /^(pip3?|python3?\s+-m\s+pip)\s+config\s+set\b/.test(s) || /^poetry\s+source\s+add\b/.test(s)))
        no('package-source', SOURCE);
      if (/^cargo\b/.test(s) && /\s--(git|registry|index)\b/.test(` ${s}`)) no('package-source', 'cargo install or add from git or another registry. Only crates.io.');
      if (/^(add-apt-repository|apt-key)\b/.test(s) || /^winget\s+source\s+add\b/.test(s)) no('package-source', SOURCE);
      if ((m = s.match(/^(?:npm\s+(?:i|install|add|in|isntall)|pnpm\s+(?:add|i|install)|yarn\s+(?:global\s+)?add|bun\s+(?:add|i|install))\b(.*)$/)))
        installs.push({ eco: 'npm', specs: positional(m[1]).map(npmName) });
      else if ((m = s.match(/^(?:npx|bunx|pnpx|npm\s+(?:exec|x)|pnpm\s+(?:dlx|exec)|yarn\s+dlx|bun\s+x)\b(.*)$/))) {
        if (/\s--no-install\b|\s--offline\b/.test(` ${m[1]}`) || /^pnpm\s+exec\b/.test(s)) continue;
        const pkgs = []; let first = ''; // npx's own flags come before the command
        for (let i = 0, w = words(m[1]); i < w.length && !first; i++) {
          const pm = w[i].match(/^(-p|--package)(=(.*))?$/);
          if (pm) pkgs.push(unq(pm[3] !== undefined ? pm[3] : (w[++i] || '')));
          else if (/^(-c|--call)$/.test(w[i])) i++;
          else if (!w[i].startsWith('-')) first = unq(w[i]);
        }
        installs.push({ eco: 'npm', runner: true, specs: (pkgs.length ? pkgs : first ? [first] : []).map(npmName) });
      } else if ((m = s.match(/^cargo(?:\s+\+\S+)?\s+(add|install)\b(.*)$/))) {
        if (m[1] === 'install' && /\s--list\b/.test(` ${m[2]}`)) continue;
        if (m[1] === 'install' && (/\s--path\b/.test(` ${m[2]}`) || positional(m[2]).some(a => LOCAL.test(a)))) no('global-install', GLOBAL);
        installs.push({ eco: 'cargo', specs: positional(m[2]).map(a => ({ name: a.split('@')[0] })) });
      } else if ((m = s.match(/^(?:(?:python3?\s+-m\s+)?pip3?\s+install|uv\s+pip\s+install|uv\s+add|uv\s+tool\s+(?:install|run)|pipx\s+(?:install|run)|poetry\s+add|pdm\s+add)\b(.*)$/))) {
        const specs = positional(m[1]).map(pyName);
        if (/^(uv\s+tool|pipx)\s+install\b/.test(s) && specs.some(x => x.local)) no('global-install', GLOBAL);
        installs.push({ eco: 'pypi', specs });
      } else if ((m = s.match(/^uvx\b(.*)$/))) {
        const from = flagValues(m[1], /^--from(=(.*))?$/), first = positional(m[1])[0];
        installs.push({ eco: 'pypi', specs: (from.length ? from : first ? [first] : []).map(pyName) });
      } else if ((m = s.match(/^go\s+(get|install)\b(.*)$/))) {
        installs.push({ eco: 'go', specs: positional(m[2]).filter(a => !/^(all|\.\.\.)$/.test(a)).map(a => (LOCAL.test(a) || !/^[\w-]+\.[\w.-]+\//.test(a) ? { local: true } : { name: a.split('@')[0] })) });
      }
    }
    if (installs.length) {
      const pyNorm = x => x.toLowerCase().replace(/[-_.]+/g, '-');
      const declared = {}; // eco -> names in the repo's manifests, parsed by stacks.mjs
      const ls = d => { try { return readdirSync(join(root, d)).map(f => (d ? `${d}/${f}` : f)); } catch { return []; } };
      for (const f of [...ls(''), ...ls('src-tauri')]) {
        const dep = depsFor(f);
        if (!dep) continue;
        let text = '';
        try { text = readFileSync(join(root, f), 'utf8'); } catch {}
        (declared[dep.eco] ||= []).push(...dep.parse(text));
      }
      const inManifest = (eco, n) => (declared[eco] || []).some(x => (eco === 'pypi' ? pyNorm(x) === pyNorm(n) : eco === 'go' ? n === x || n.startsWith(`${x}/`) : x === n));
      const KNOWN_RUNNERS = new Set('skills playwright @playwright/test husky prettier typescript tsc eslint vercel supabase create-next-app shadcn shadcn-ui lighthouse @lhci/cli tsx vitest jest @biomejs/biome biome lint-staged prisma drizzle-kit wrangler npm-check-updates knip serve http-server turbo create-vite create-tauri-app @tauri-apps/cli tauri pip-audit ruff'.split(' '));
      const okFile = readJson('.claude/state/deps-ok.json');
      const allowPk = new Set((kitCfg.allowPackages || []).map(String));
      const checked = (eco, n) => { const e = okFile[`${eco}:${n}`]; return allowPk.has(`${eco}:${n}`) || (e && /^(PASS|WARN)$/.test(e.verdict) && now - e.at < 7 * DAY_MS); };
      for (const inst of installs) for (const sp of inst.specs) {
        if (sp.local) continue;
        if (sp.bad) no('package-source', `installing from a URL, git or a tarball (${sp.bad}). Only the public registry; Kim installs anything else himself.`);
        const n = sp.name;
        if (!n || canPush || inManifest(inst.eco, n) || checked(inst.eco, n)) continue;
        if (inst.runner && (KNOWN_RUNNERS.has(n) || existsSync(join(root, 'node_modules', '.bin', n)))) continue;
        no('deps-unchecked', `installing the new ${inst.eco} package "${n}" before its safety check. Run \`node .claude/kit/kit.mjs deps ${inst.eco} ${n} --why "<what it is for>"\` as its own command first: PASS or WARN lets this install run. FAIL: pick a well-known package (Kim can allow one in .claude/kit.json "install": {"allowPackages": ["${inst.eco}:${n}"]}).`);
      }
    }

  } catch (e) {
    if (e.rule) return [e.rule, e.message];
    throw e;
  }
  return null;
}
