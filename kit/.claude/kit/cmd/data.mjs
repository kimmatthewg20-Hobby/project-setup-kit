// Data safety for apps on Supabase, Neon or Postgres (pre-commit with --staged, CI and check without it).
//   node .claude/kit/kit.mjs data            the whole repo        node .claude/kit/kit.mjs data --staged   staged files only
// FAIL (exit 1):
//   1. a migration creates a table and no migration (that file or a later one) turns row level security on for it
//   2. a server secret in client code ('use client' files, data.clientPaths); a public env name (NEXT_PUBLIC_, VITE_...)
//      holding a secret word, anywhere
//   3. a database server in .mcp.json that can write (Supabase: read_only=true and project_ref; Neon, Postgres: read-only)
// WARN: a DATABASE_URL in .env, .env.local or .env.development* whose host is in data.prodHosts; an unknown database server
// in .mcp.json. Names and files only: a value is never printed. Off when the repo shows no Supabase, Neon or Postgres.
// Exceptions live in .claude/kit.json (data.*), which only Kim can edit.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { git, parseArgs, readText, repoRoot, settings, isTestFile } from '../lib.mjs';
import { detectData } from '../stacks.mjs';

const MIGRATION = /(^|\/)(migrations?|drizzle|supabase\/schemas)\/.*\.sql$/i;
const CODE = /\.(m?[jt]sx?|c[jt]s|vue|svelte|astro|html)$/;
const SKIP = /(^|\/)(\.claude|\.git|node_modules|\.next|dist|build|\.vercel|\.trash|\.scratch)\/|(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|CHANGELOG[^/]*)$/;
const SECRET_WORD = /SECRET|SERVICE_ROLE|PRIVATE|PASSWORD/;
const PUBLIC_NAME = /\b(?:NEXT_PUBLIC|NUXT_PUBLIC|EXPO_PUBLIC|PUBLIC|VITE|REACT_APP|GATSBY)_[A-Z0-9_]+/g;
const SERVER_NAME = /\b(SUPABASE_SERVICE_ROLE_KEY|SUPABASE_SECRET_KEY|service_role|sb_secret_\w*|DATABASE_URL|NEON_\w*_URL)\b/g;
const ENV_REF = /\b(?:process\.env|import\.meta\.env)\s*(?:\.\s*|\[\s*['"`])([A-Za-z_]\w*)/g;
const ENV_DESTRUCTURE = /\{([^{}]*)\}\s*=\s*(?:process\.env|import\.meta\.env)\b/g;
const DB_URL_NAME = /^(?:\w+_)?DATABASE_URL$|^POSTGRES_URL\w*$|^DIRECT_URL$/;

const lineAt = (text, i) => text.slice(0, i).split('\n').length;
// Blank comments (and, with strings: true, string bodies) so they never match; newlines stay, so line numbers hold.
// sql: '' inside a string is a quote and backslash is plain; otherwise ' and " strings end at the line's end.
function blank(text, { line, quotes, strings, sql = false }) {
  let out = '', i = 0;
  const keep = s => s.replace(/[^\n]/g, ' ');
  while (i < text.length) {
    const c = text[i];
    let e = i + 1;
    if (text.startsWith(line, i)) { const j = text.indexOf('\n', i); e = j < 0 ? text.length : j; out += keep(text.slice(i, e)); }
    else if (sql && /^\$\w*\$/.test(text.slice(i, i + 64))) { // a $tag$ body is copied as is: a ' inside it starts no string
      const tag = text.slice(i).match(/^\$\w*\$/)[0], j = text.indexOf(tag, i + tag.length);
      e = j < 0 ? text.length : j + tag.length; out += text.slice(i, e);
    } else if (text.startsWith('/*', i)) { const j = text.indexOf('*/', i + 2); e = j < 0 ? text.length : j + 2; out += keep(text.slice(i, e)); }
    else if (quotes.includes(c)) {
      let j = i + 1;
      while (j < text.length && text[j] !== c && (sql || c === '`' || text[j] !== '\n')) j += !sql && text[j] === '\\' ? 2 : 1;
      e = Math.min(j + 1, text.length);
      out += strings ? c + keep(text.slice(i + 1, e - 1)) + (text[e - 1] === c && e - 1 > i ? c : '') : text.slice(i, e);
    } else out += c;
    i = e;
  }
  return out;
}

// --- 1. Row level security --------------------------------------------------------------------------------------------
const ID = String.raw`(?:"(?:[^"]|"")+"|[A-Za-z_][\w$]*)`;
const QUAL = String.raw`(${ID})(?:\s*\.\s*(${ID}))?`;
const STMT = new RegExp(String.raw`\b(?:(create)\s+(?:(?:global\s+|local\s+)?(temp|temporary)\s+|unlogged\s+)?table\s+(?:if\s+not\s+exists\s+)?${QUAL}|(alter)\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?${QUAL}([^;]*)|(drop)\s+table\s+(?:if\s+exists\s+)?([^;]*))`, 'gi');
const norm = id => (id.startsWith('"') ? id.slice(1, -1).replace(/""/g, '"') : id.toLowerCase());
const tableKey = (a, b) => (b ? `${norm(a)}.${norm(b)}` : `public.${norm(a)}`);
// The folder that orders a migration set: everything up to the last migrations/, drizzle/ or supabase/schemas/.
const setOf = f => f.match(/^(.*(?:^|\/)(?:migrations?|drizzle|supabase\/schemas)\/)/i)[1].toLowerCase();

function rlsCheck(files, read, report, exempt) {
  const sets = new Map();
  for (const f of files.filter(x => MIGRATION.test(x)).sort()) (sets.get(setOf(f)) || sets.set(setOf(f), []).get(setOf(f))).push(f);
  for (const list of sets.values()) {
    const state = new Map(); // table -> {on, file, line, why}
    for (const f of list) {
      const sql = blank(read(f), { line: '--', quotes: ["'"], strings: true, sql: true });
      for (const m of sql.matchAll(STMT)) {
        if (m[1]) { if (!m[2]) state.set(tableKey(m[3], m[4]), { on: false, file: f, line: lineAt(sql, m.index), why: 'created without row level security' }); }
        else if (m[5]) {
          const key = tableKey(m[6], m[7]), st = state.get(key) || { file: f, line: lineAt(sql, m.index) };
          if (/\benable\s+row\s+level\s+security\b/i.test(m[8])) state.set(key, { ...st, on: true });
          if (/\bdisable\s+row\s+level\s+security\b/i.test(m[8])) state.set(key, { on: false, file: f, line: lineAt(sql, m.index), why: 'row level security is turned off' });
        } else for (const t of m[10].split(',')) { const q = t.trim().match(new RegExp(`^${QUAL}`)); if (q) state.delete(tableKey(q[1], q[2])); }
      }
    }
    for (const [key, st] of state) {
      if (st.on || exempt.includes(key.split('.')[0])) continue;
      report('FAIL', st.file, st.line, `table ${key}: ${st.why}. Add "alter table ${key} enable row level security;" and its policies`);
    }
  }
}

// --- 2. Server secrets in client code ---------------------------------------------------------------------------------
const globRe = g => new RegExp(`^${g.replace(/[.+^$()|\\{}]/g, '\\$&').replace(/\*\*\//g, '\u0000').replace(/\*\*/g, '.*')
  .replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]').replace(/\u0000/g, '(?:.*/)?')}$`);
function clientCheck(files, read, report, cfg) {
  const client = cfg.clientPaths.map(globRe), allow = new Set(cfg.allowNames);
  for (const f of files) {
    if (SKIP.test(f)) continue;
    const text = read(f);
    if (!text || text.includes('\u0000')) continue;
    for (const m of text.matchAll(PUBLIC_NAME))
      if (SECRET_WORD.test(m[0]) && !allow.has(m[0])) report('FAIL', f, lineAt(text, m.index), `${m[0]}: a public env name is built into the browser bundle; a secret must not have one`);
    if (!CODE.test(f) || isTestFile(f, { inline: false })) continue;
    const base = f.split('/').pop();
    const isClient = /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*['"]use client['"]/.test(text) || (!/server/i.test(base) && client.some(re => re.test(f)));
    if (!isClient) continue;
    const code = blank(text, { line: '//', quotes: ['"', "'", '`'], strings: false });
    const hits = new Map(); // "line name" -> line
    const hit = (i, name) => { if (!allow.has(name)) hits.set(`${lineAt(code, i)} ${name}`, lineAt(code, i)); };
    for (const m of code.matchAll(SERVER_NAME)) hit(m.index, m[1]);
    for (const m of code.matchAll(ENV_REF)) if (SECRET_WORD.test(m[1].toUpperCase())) hit(m.index, m[1]);
    for (const m of code.matchAll(ENV_DESTRUCTURE))
      for (const n of m[1].split(',').map(s => s.trim().split(/[:=\s]/)[0])) if (n && SECRET_WORD.test(n.toUpperCase())) hit(m.index, n);
    for (const [key, n] of [...hits].sort((a, b) => a[1] - b[1]))
      report('FAIL', f, n, `${key.split(' ')[1]} in client code: server secrets stay on the server (route handler, server action, edge function)`);
  }
}

// --- 3. Database servers in .mcp.json ---------------------------------------------------------------------------------
const RO = /[?&](read_only|readonly)=true\b|(^|\s)--read-?only(=true)?(\s|$)|--access-mode[= ]restricted\b/i;
function mcpCheck(text, report) {
  let j;
  try { j = JSON.parse(text); } catch { report('FAIL', '.mcp.json', 0, 'not valid JSON'); return; }
  for (const [name, s] of Object.entries((j && j.mcpServers) || {})) {
    const all = [s.url, s.command, ...(s.args || []), ...Object.values(s.env || {})].filter(Boolean).join(' ');
    const ro = RO.test(all) || Object.entries(s.headers || {}).some(([k, v]) => /^x-read-only$/i.test(k) && /^true$/i.test(String(v)));
    const fail = (kind, need) => report('FAIL', '.mcp.json', 0, `server "${name}" (${kind}) can write to the database: add ${need}`);
    if (/supabase/i.test(all)) {
      const need = [!ro && 'read_only=true (--read-only)', !/project_ref=|--project-ref/i.test(all) && 'project_ref=<ref> (--project-ref)'].filter(Boolean);
      if (need.length) fail('Supabase', need.join(' and '));
    } else if (/neon/i.test(all)) { if (!ro) fail('Neon', 'readonly=true to the URL (or the x-read-only: true header)'); }
    else if (/@modelcontextprotocol\/server-postgres\b/.test(all)) continue; // runs every query in a read-only transaction
    else if (/postgres|postgresql:\/\//i.test(all)) { if (!ro) fail('Postgres', 'its read-only flag (postgres-mcp: --access-mode=restricted)'); }
    else if (/\b(sql|database|db|pg)\b|mysql|mongo/i.test(`${name} ${all}`) && !ro)
      report('WARN', '.mcp.json', 0, `server "${name}" looks like a database server the kit does not know: make sure it is read-only and scoped to one project`);
  }
}
const mcpHasDb = text => /supabase|neon|postgres/i.test(text);

// --- 4. Production database in local env files ------------------------------------------------------------------------
function envCheck(root, report, cfg) {
  const allow = new Set(cfg.allowNames);
  for (const f of readdirSync(root).filter(n => /^\.env(\.local|\.development[\w.-]*)?$/.test(n)).sort()) {
    readText(join(root, f)).split('\n').forEach((l, i) => {
      const m = l.match(/^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*)$/);
      if (!m) return;
      const [, key, raw] = m;
      if (SECRET_WORD.test(key) && /^(NEXT_PUBLIC|NUXT_PUBLIC|EXPO_PUBLIC|PUBLIC|VITE|REACT_APP|GATSBY)_/.test(key) && !allow.has(key))
        report('WARN', f, i + 1, `${key}: a public env name is built into the browser bundle; a secret must not have one`);
      if (!DB_URL_NAME.test(key) || !cfg.prodHosts.length) return;
      let host = '';
      try { host = new URL(raw.trim().replace(/^(['"])(.*)\1$/, '$2')).hostname.toLowerCase(); } catch { return; }
      if (cfg.prodHosts.some(p => p && host.includes(String(p).toLowerCase())))
        report('WARN', f, i + 1, `${key} points at a production host (kit.json data.prodHosts): use a dev branch for local work and for Claude`);
    });
  }
}

export async function main(argv) {
  const args = parseArgs(argv);
  const root = repoRoot();
  if (!root) { console.error('data: not inside a git repo'); return 2; }
  const cfg = settings('data', root).value.data;
  const staged = args.has('--staged');
  const lsList = a => { const out = git(a, { cwd: root }); if (out === null) throw new Error(`git ${a.join(' ')} failed`); return out.split('\n').filter(Boolean); };
  const indexFiles = lsList(['ls-files']);
  const files = staged ? lsList(['diff', '--cached', '--name-only', '--diff-filter=ACMR']) : lsList(['ls-files', '-co', '--exclude-standard']);
  const read = f => {
    if (staged) return git(['show', `:${f}`], { cwd: root }) || '';
    try { return statSync(join(root, f)).size > 1e6 ? '' : readFileSync(join(root, f), 'utf8'); } catch { return ''; }
  };
  const mcpText = staged ? (files.includes('.mcp.json') ? read('.mcp.json') : '') : readText(join(root, '.mcp.json'));
  const found = detectData(root);
  if (!found.length && !mcpHasDb(staged ? readText(join(root, '.mcp.json')) : mcpText)) {
    if (!staged) console.log('data: no Supabase, Neon or Postgres found; nothing to check');
    return 0;
  }

  const lines = [];
  const report = (level, file, line, msg) => lines.push({ level, text: `${level} ${file}${line ? `:${line}` : ''}: ${msg}` });
  if (cfg.rls !== 'off') {
    // Staged: the migration sets as the index holds them, reported only for tables a staged file creates or changes.
    const migrations = staged ? indexFiles : files;
    const mine = staged ? new Set(files) : null;
    rlsCheck(migrations, read, (l, f, n, m) => (!mine || mine.has(f)) && report(l, f, n, m), cfg.rlsExemptSchemas);
  }
  clientCheck(files, read, report, cfg);
  if (mcpText) mcpCheck(mcpText, report);
  envCheck(root, report, cfg);

  for (const l of lines) (l.level === 'FAIL' ? console.error : console.log)(`data: ${l.text}`);
  const fails = lines.filter(l => l.level === 'FAIL').length;
  if (fails) console.error(`data: ${fails} problem(s) for ${found.join(', ') || 'the database server in .mcp.json'}; see .claude/rules/kit-supabase.md`);
  else if (!staged) console.log(`data: ok (${found.join(', ') || '.mcp.json'}${lines.length ? `, ${lines.length} warning(s)` : ''})`);
  return fails ? 1 : 0;
}
