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
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { exit } from '../lib.mjs';

export async function main(argv) {

  const STATE = '.claude/state/deps-ok.json';
  const DAY = 24 * 60 * 60 * 1000;
  const UA = 'project-setup-kit dep-check';
  const readJson = f => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return {}; } };
  const kit = readJson('.claude/kit.json');
  const allowed = new Set(((kit.install || {}).allowPackages || []).map(String));
  const why = argv.includes('--why') ? String(argv[argv.indexOf('--why') + 1] || '') : '';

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
    if (f.ageDays !== null && f.ageDays < 30) fail.push(`brand new (first published ${f.ageDays} days ago)`);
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
  const fresh = key => state[key] && /^(PASS|WARN)$/.test(state[key].verdict) && Date.now() - state[key].at < 7 * DAY;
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

  // New dependency names in a staged manifest, compared with HEAD.
  const git = args => spawnSync('git', args, { encoding: 'utf8' });
  const show = (rev, f) => { const r = git(['show', `${rev}:${f}`]); return r.status === 0 ? r.stdout : ''; };
  const depsOf = (file, text) => {
    if (!text) return [];
    const base = file.split('/').pop();
    if (base === 'package.json') {
      let j = {}; try { j = JSON.parse(text); } catch { return []; }
      return ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'].flatMap(k => Object.keys(j[k] || {})).map(n => ['npm', n]);
    }
    if (base === 'Cargo.toml') {
      const out = []; let inDeps = false;
      for (const line of text.split('\n')) {
        const h = line.match(/^\s*\[([^\]]+)\]/);
        if (h) {
          const t = h[1].trim(), dot = t.match(/^(?:.*\.)?(?:dev-|build-)?dependencies\.([\w-]+)$/);
          if (dot) { out.push(['cargo', dot[1]]); inDeps = false; } else inDeps = /(^|\.)(dev-|build-)?dependencies$/.test(t);
          continue;
        }
        const m = inDeps && line.match(/^\s*([\w-]+)\s*=/);
        if (m) { const p = line.match(/package\s*=\s*"([\w-]+)"/); out.push(['cargo', p ? p[1] : m[1]]); }
      }
      return out;
    }
    if (base === 'go.mod') {
      return [...text.matchAll(/^\s*(?:require\s+)?([\w.-]+\.[\w.\/~-]+)\s+v[\w.+-]+/gm)].filter(m => !/^(module|go|toolchain)\b/.test(m[1])).map(m => ['go', m[1]]);
    }
    if (/^requirements.*\.txt$/.test(base)) {
      return text.split('\n').map(l => l.replace(/#.*/, '').trim()).filter(l => l && !l.startsWith('-')).map(l => l.match(/^[A-Za-z0-9._-]+/)).filter(Boolean).map(m => ['pypi', m[0]]);
    }
    if (base === 'pyproject.toml') { // dependency arrays and [tool.poetry.*dependencies] keys
      const out = []; let table = '';
      for (const line of text.split('\n')) {
        const h = line.match(/^\s*\[([^\]]+)\]/);
        if (h) { table = h[1].trim(); continue; }
        if (/poetry\.(group\.[\w-]+\.)?(dev-)?dependencies$/.test(table)) { const m = line.match(/^\s*([A-Za-z0-9._-]+)\s*=/); if (m && m[1] !== 'python') out.push(['pypi', m[1]]); }
      }
      for (const arr of text.matchAll(/(?:^|\n)\s*(?:dependencies|[\w-]+)\s*=\s*\[([\s\S]*?)\]/g))
        if (/dependencies|optional-dependencies|dependency-groups/.test(text.slice(Math.max(0, arr.index - 400), arr.index + 20)))
          for (const q of arr[1].matchAll(/["']([A-Za-z0-9][A-Za-z0-9._-]*)/g)) out.push(['pypi', q[1]]);
      return out;
    }
    return [];
  };

  if (argv[0] === '--list') {
    const rows = Object.entries(state).sort((a, b) => b[1].at - a[1].at);
    console.log(rows.length ? rows.map(([k, v]) => `${new Date(v.at).toISOString().slice(0, 10)} ${v.verdict.padEnd(4)} ${k}${v.why ? ` - ${v.why}` : ''}  (${(v.notes || []).join('; ')})`).join('\n') : 'dep-check: nothing checked yet');
    exit(0);
  }

  if (argv[0] === '--staged') {
    if (process.env.CLAUDECODE !== '1') exit(0); // Kim's own commits: his choice
    const files = git(['diff', '--cached', '--name-only', '--diff-filter=AM']).stdout.split('\n')
      .filter(f => /(^|\/)(package\.json|Cargo\.toml|go\.mod|pyproject\.toml|requirements[^/]*\.txt)$/.test(f) && !/node_modules\//.test(f));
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
  if (!/^(npm|cargo|pypi|go)$/.test(eco || '')) {
    console.log('usage: node .claude/kit/kit.mjs deps <npm|cargo|pypi|go> <name>... [--why "<reason>"] | --staged | --list');
    exit(2);
  }
  const names = argv.slice(1).filter((a, i, all) => !a.startsWith('--') && all[i] !== '--why' && (i === 0 || all[i - 1] !== '--why'));
  if (!names.length) { console.log('dep-check: name at least one package'); exit(2); }
  exit(run(eco, names, false) ? 1 : 0);
  return 0;
}
