// The stack table: what check, floor, mutate, deps and the installer's .gitignore know about a language or toolchain.
// Per entry: detect(has); checks(ctx) -> { steps: [[name, cmd | null (missing tool, fails), from, mode?]], fix };
// deps { files, eco, parse(text) }; floor regex sources (silence, easier, stub, loose, config); ignores (.gitignore lines).
// Adding a stack is NOT one entry: an entry here and rules/kit-<stack>.md, then, as far as the stack has them: cmd/deps.mjs
// (registry fetcher, popular list, install-command parser), kit.schema.json (allowPackages pattern), hooks/session.mjs (cloud
// prefetch), merge/settings.json (allow) and merge/settings.local.json (sandbox writes, domains), merge/ci.yml (a job),
// danger.mjs (publish CLIs), cmd/floor.mjs (build folders), hooks/guard.mjs (registry config files).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const cargoParse = text => {
  const out = []; let inDeps = false;
  for (const line of text.split('\n')) {
    const h = line.match(/^\s*\[([^\]]+)\]/);
    if (h) {
      const t = h[1].trim(), dot = t.match(/^(?:.*\.)?(?:dev-|build-)?dependencies\.([\w-]+)$/);
      if (dot) { out.push(dot[1]); inDeps = false; } else inDeps = /(^|\.)(dev-|build-)?dependencies$/.test(t);
      continue;
    }
    const m = inDeps && line.match(/^\s*([\w-]+)\s*=/);
    if (m) { const p = line.match(/package\s*=\s*"([\w-]+)"/); out.push(p ? p[1] : m[1]); }
  }
  return out;
};
const pyParse = (text, base) => {
  if (/^requirements.*\.txt$/.test(base))
    return text.split('\n').map(l => l.replace(/#.*/, '').trim()).filter(l => l && !l.startsWith('-')).map(l => l.match(/^[A-Za-z0-9._-]+/)).filter(Boolean).map(m => m[0]);
  const out = []; let table = ''; // pyproject.toml: dependency arrays and [tool.poetry.*dependencies] keys
  for (const line of text.split('\n')) {
    const h = line.match(/^\s*\[([^\]]+)\]/);
    if (h) { table = h[1].trim(); continue; }
    if (/poetry\.(group\.[\w-]+\.)?(dev-)?dependencies$/.test(table)) { const m = line.match(/^\s*([A-Za-z0-9._-]+)\s*=/); if (m && m[1] !== 'python') out.push(m[1]); }
  }
  for (const arr of text.matchAll(/(?:^|\n)\s*(?:dependencies|[\w-]+)\s*=\s*\[([\s\S]*?)\]/g))
    if (/dependencies|optional-dependencies|dependency-groups/.test(text.slice(Math.max(0, arr.index - 400), arr.index + 20)))
      for (const q of arr[1].matchAll(/["']([A-Za-z0-9][A-Za-z0-9._-]*)/g)) out.push(q[1]);
  return out;
};

export const STACKS = [
  {
    id: 'node',
    detect: has => has('package.json'),
    ignores: ['playwright-report/', 'test-results/', 'e2e/.auth/', 'reports/mutation/', '.stryker-tmp/'],
    checks({ has, readJson }) {
      const pkg = readJson('package.json');
      const scripts = pkg.scripts || {};
      const pm = has('pnpm-lock.yaml') ? 'pnpm' : has('yarn.lock') ? 'yarn' : 'npm';
      const run = name => [pm, 'run', name];
      let fix = null;
      if (scripts.format) fix = run('format');
      else if (has('biome.json') || has('biome.jsonc')) fix = ['npx', '--no-install', 'biome', 'check', '--write', '.'];
      else if (pkg.devDependencies?.prettier || pkg.dependencies?.prettier) fix = ['npx', '--no-install', 'prettier', '--write', '.'];
      const steps = ['lint', 'typecheck', 'test', 'build'].filter(n => scripts[n]).map(n => [n, run(n), `package.json "${n}" script`]);
      return { steps, fix };
    },
    deps: { files: /^package\.json$/, eco: 'npm', parse: text => {
      let j = {}; try { j = JSON.parse(text); } catch { return []; }
      return ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'].flatMap(k => Object.keys(j[k] || {}));
    } },
    floor: {
      silence: ['@ts-(ignore|nocheck|expect-error)', 'eslint-disable', 'biome-ignore', 'oxlint-disable', '(istanbul|c8|v8)\\s+ignore', '\\bas\\s+any\\b'],
      easier: ['\\b(it|test|describe|suite)\\.(skip|only|todo|fixme)\\s*\\(', '\\bx(it|describe|test)\\s*\\(', '\\btest\\.fail\\s*\\('],
      stub: ['throw\\s+new\\s+\\w*Error\\s*\\(\\s*[\'"`][^\'"`]*not\\s+(yet\\s+)?implemented'],
      loose: ['"strict"\\s*:\\s*false', '"(noImplicitAny|strictNullChecks|noUncheckedIndexedAccess|noUnusedLocals|noUnusedParameters|noFallthroughCasesInSwitch)"\\s*:\\s*false',
        ':\\s*\\[?\\s*["\'](off)["\']', '"level"\\s*:\\s*"off"', '\\bretries\\s*:\\s*[1-9]', 'passWithNoTests'],
      config: ['tsconfig[^/]*\\.json', 'jsconfig\\.json', '\\.?eslint[^/]*', 'biome\\.jsonc?', '\\.oxlintrc[^/]*', '(vitest|vite|jest|playwright)\\.config\\.[^/]+', 'package\\.json'],
    },
  },
  {
    id: 'rust', // the root crate or workspace, else a Tauri app's src-tauri/ crate
    detect: has => has('Cargo.toml') || has('src-tauri/Cargo.toml'),
    ignores: ['target/'],
    checks({ has, onPath, works }) {
      const manifest = has('Cargo.toml') ? 'Cargo.toml' : 'src-tauri/Cargo.toml';
      const mp = ['--manifest-path', manifest];
      if (!onPath('cargo')) return { steps: [['test', null, 'cargo not found: install Rust with rustup (https://rustup.rs)']], fix: null };
      const clippy = works('cargo', ['clippy', '--version']), fmt = works('cargo', ['fmt', '--version']);
      return {
        fix: fmt ? ['cargo', 'fmt', '--all', ...mp] : null,
        steps: [
          ['format', fmt ? ['cargo', 'fmt', '--all', ...mp, '--', '--check'] : null, fmt ? manifest : 'rustfmt missing: rustup component add rustfmt'],
          ['lint', clippy ? ['cargo', 'clippy', ...mp, '--workspace', '--all-targets', '--', '-D', 'warnings'] : null,
            clippy ? `${manifest} (clippy, warnings are errors)` : 'clippy missing: rustup component add clippy'],
          ['test', ['cargo', 'test', ...mp, '--workspace'], manifest],
          ['build', ['cargo', 'build', ...mp, '--workspace'], manifest],
        ],
      };
    },
    deps: { files: /^Cargo\.toml$/, eco: 'cargo', parse: cargoParse },
    floor: {
      silence: ['#!?\\[allow\\(', '#\\[cfg_attr\\([^\\]]*\\ballow\\(', '#\\[expect\\('],
      easier: ['#\\[ignore\\b', '#\\[cfg\\(any\\(\\)\\)\\]'],
      stub: ['\\bunimplemented!', '\\btodo!\\('],
      loose: ['\\b(warnings|unsafe_code|clippy::\\w+|missing_docs|unused\\w*|dead_code)\\s*=\\s*("allow"|\\{[^}]*level\\s*=\\s*"allow")', '-A\\s*warnings', '--cap-lints'],
      config: ['Cargo\\.toml', '\\.?clippy\\.toml', '\\.?rustfmt\\.toml', '\\.cargo\\/config(\\.toml)?'],
    },
  },
  {
    id: 'python',
    detect: has => has('pyproject.toml') || has('requirements.txt') || has('setup.py'),
    ignores: ['.venv/', '__pycache__/'],
    checks({ has, read, onPath, files }) {
      const pyproject = read('pyproject.toml');
      const prefix = has('uv.lock') ? ['uv', 'run'] : has('poetry.lock') ? ['poetry', 'run'] : [];
      const tool = (bin, configured) => configured && (prefix.length || onPath(bin));
      const deps = pyproject + read('requirements.txt') + read('requirements-dev.txt');
      const steps = [];
      let fix = null;
      if (tool('ruff', /\[tool\.ruff/.test(pyproject) || has('ruff.toml') || has('.ruff.toml') || /\bruff\b/.test(deps))) {
        fix = [...prefix, 'ruff', 'format', '.'];
        steps.push(['format', [...prefix, 'ruff', 'format', '--check', '.'], 'ruff'], ['lint', [...prefix, 'ruff', 'check', '.'], 'ruff']);
      }
      if (tool('mypy', /\[tool\.mypy/.test(pyproject) || has('mypy.ini'))) steps.push(['typecheck', [...prefix, 'mypy', '.'], 'mypy']);
      else if (tool('pyright', /\[tool\.pyright/.test(pyproject) || has('pyrightconfig.json'))) steps.push(['typecheck', [...prefix, 'pyright'], 'pyright']);
      const hasTests = has('tests') || has('test') || /\[tool\.pytest/.test(pyproject) || has('pytest.ini') || files().some(f => /^test_.*\.py$|_test\.py$/.test(f));
      if (hasTests) steps.push(['test', prefix.length ? [...prefix, 'pytest'] : ['python3', '-m', 'pytest'], 'pytest']);
      return { steps, fix };
    },
    deps: { files: /^(pyproject\.toml|requirements[^/]*\.txt)$/, eco: 'pypi', parse: pyParse },
    floor: {
      silence: ['#\\s*noqa', '#\\s*type:\\s*ignore', '#\\s*pyright:\\s*ignore', '#\\s*pragma:\\s*no\\s*cover'],
      easier: ['@pytest\\.mark\\.(skip|xfail)', '\\bpytest\\.skip\\('],
      stub: ['\\bpass\\s*#\\s*(stub|todo)'],
      loose: ['\\b(ignore_errors|ignore_missing_imports)\\s*=\\s*[Tt]rue', '\\bstrict\\s*=\\s*(false|False)'],
      config: ['pyproject\\.toml', 'setup\\.cfg', 'mypy\\.ini', '\\.?ruff\\.toml', 'pytest\\.ini', 'tox\\.ini', 'pyrightconfig\\.json'],
    },
  },
  {
    id: 'go',
    detect: has => has('go.mod'),
    checks({ onPath }) {
      if (!onPath('go')) return { steps: [['test', null, 'go not found: install Go (https://go.dev/dl)']], fix: null };
      return {
        fix: ['gofmt', '-w', '.'],
        steps: [['format', ['gofmt', '-l', '.'], 'gofmt (lists unformatted files)', 'emptyOutput'], ['lint', ['go', 'vet', './...'], 'go vet'],
          ['test', ['go', 'test', './...'], 'go test'], ['build', ['go', 'build', './...'], 'go build']],
      };
    },
    deps: { files: /^go\.mod$/, eco: 'go', parse: text =>
      [...text.matchAll(/^\s*(?:require\s+)?([\w.-]+\.[\w.\/~-]+)\s+v[\w.+-]+/gm)].filter(m => !/^(module|go|toolchain)\b/.test(m[1])).map(m => m[1]) },
    floor: { silence: ['\\/\\/\\s*nolint\\b'], easier: ['\\bt\\.(Skip|SkipNow)\\('], stub: [], loose: ['\\bdisable-all\\s*:\\s*true'], config: ['\\.golangci\\.ya?ml'] },
  },
];

// Floor rules that belong to no one stack.
const GENERIC_FLOOR = {
  silence: ['nosemgrep', 'gitleaks:allow'], easier: [], stub: ['catch\\s*(\\([^)]*\\))?\\s*\\{\\s*\\}'],
  loose: ['"allowNone"\\s*:\\s*true', '"(test|lint|typecheck|format)[\\w:]*"\\s*:\\s*false', '\\|\\|\\s*(true|exit 0)\\b', '--no-verify'],
  config: ['\\.claude\\/kit\\.json'],
};
const floorPart = k => [...STACKS.flatMap(s => s.floor[k]), ...GENERIC_FLOOR[k]];
export const FLOOR = {
  silence: new RegExp(floorPart('silence').join('|')),
  easier: new RegExp(floorPart('easier').join('|')),
  stub: new RegExp(floorPart('stub').join('|'), 'i'),
  loose: new RegExp(floorPart('loose').join('|')),
  config: new RegExp(`(^|\\/)(${floorPart('config').join('|')})$`),
};

// Source files the floor guard reads (any language, not only the stacks above).
export const CODE_FILE = /\.(m?[jt]sx?|c[jt]s|py|go|rs|rb|java|kts?|swift|php|cs|vue|svelte|astro|sql|sh)$/;

// Test files. inline: a Rust file with #[cfg(test)] or #[test] counts too (Rust keeps unit tests in the source file).
const TEST_PATH = /(^|\/)(e2e|tests?|__tests__|__mocks__|benches|androidTest|testFixtures|specs?|fixtures?|testdata)\/|\.(test|spec)\.|_test\.|(^|\/)test_|(^|\/)conftest\.py$/;
export function isTestFile(f, { inline = true, root = '.' } = {}) {
  if (TEST_PATH.test(f)) return true;
  if (!inline || !f.endsWith('.rs')) return false;
  try { return /#\[(cfg\(test\)|test)\]/.test(readFileSync(join(root, f), 'utf8')); } catch { return false; }
}

export const detectStacks = (root = '.') => STACKS.filter(s => s.detect(f => existsSync(join(root, f)))).map(s => s.id);

// deps --staged: the manifest a staged file is, or null.
export const depsFor = file => {
  const base = file.split('/').pop();
  const s = STACKS.find(x => x.deps.files.test(base));
  return s ? { eco: s.deps.eco, parse: text => (text ? s.deps.parse(text, base) : []) } : null;
};

// Languages the built-in mutation engine reads: comment and string syntax, its operators, lines never mutated.
// Strings and comments are blanked before matching, so only code is mutated.
const C_LOGIC = [[' && ', ' || '], [' || ', ' && ']];
export const LANGS = {
  js: { ext: /\.(m|c)?[jt]sx?$/, line: '//', block: ['/*', '*/'], quotes: ['"', "'", '`'], bools: ['true', 'false'], logic: C_LOGIC, bang: true,
    skip: /^\s*(import\b|export\s+(\*|\{[^}]*\})\s+from\b|['"]use (strict|client|server)['"])/ },
  rs: { ext: /\.rs$/, line: '//', block: ['/*', '*/'], quotes: ['"'], bools: ['true', 'false'], logic: C_LOGIC, bang: true,
    skip: /^\s*(use\b|pub\s+use\b|mod\s+\w+\s*;|pub\s+mod\s+\w+\s*;|#!?\[|extern\s+crate\b)/ },
  py: { ext: /\.py$/, line: '#', block: null, quotes: ['"', "'"], triple: true, bools: ['True', 'False'], logic: [[' and ', ' or '], [' or ', ' and ']], not: true,
    skip: /^\s*(import\b|from\s+\S+\s+import\b|@)/ },
  kt: { ext: /\.(kt|java)$/, line: '//', block: ['/*', '*/'], quotes: ['"', "'"], triple: true, bools: ['true', 'false'], logic: C_LOGIC, bang: true,
    skip: /^\s*(import\b|package\b|@)/ },
  go: { ext: /\.go$/, line: '//', block: ['/*', '*/'], quotes: ['"', '`', "'"], raw: '`', bools: ['true', 'false'], logic: C_LOGIC, bang: true,
    skip: /^\s*(import\b|package\b|"[^"]*"\s*$)/ },
};

// Databases the data check (kit.mjs data) guards. The check is off in a repo where none is found.
const PG_DEPS = /^(pg|postgres|@vercel\/postgres|pg-promise|slonik|psycopg2?(-binary)?|psycopg(\[[\w,]+\])?|asyncpg)$/;
export const DATA_STACKS = [
  { id: 'supabase', detect: ({ has, deps }) => has('supabase') || deps.some(d => d.startsWith('@supabase/') || d === 'supabase') },
  { id: 'neon', detect: ({ deps }) => deps.some(d => d.startsWith('@neondatabase/')) },
  { id: 'postgres', detect: ({ deps, read }) => deps.some(d => PG_DEPS.test(d))
    || (deps.some(d => /^(prisma|@prisma\/client)$/.test(d)) && /provider\s*=\s*"(postgresql|postgres)"/.test(read('prisma/schema.prisma')))
    || (deps.includes('drizzle-orm') && /dialect\s*:\s*['"]postgresql['"]/.test(read('drizzle.config.ts') + read('drizzle.config.js')))
    || /^\s*(export\s+)?DATABASE_URL\s*=/m.test(read('.env.example')) },
];
export function detectData(root = '.') {
  const read = f => { try { return readFileSync(join(root, f), 'utf8'); } catch { return ''; } };
  const has = f => existsSync(join(root, f));
  const deps = ['package.json', 'requirements.txt', 'pyproject.toml'].flatMap(f => depsFor(f)?.parse(read(f)) || []);
  return DATA_STACKS.filter(s => s.detect({ has, deps, read })).map(s => s.id);
}
