// Live systems: commands that deploy, delete or change a live service, a database or GitHub. The guard stops (rule `id`) a
// program matching `cli` (also after npx, pnpm dlx, bunx...) whose arguments are not on its `allow` list, match `block`, or
// make `test(args, full)` true (full = the segment with its quoted text). One entry per service; `label` names it in the
// policy (tools/gen-policy.mjs). `gate`: Kim's signed "I authorize" in his current message lets it run as one plain command,
// with no extra click (the one gate); without it, and always without `gate`, it is blocked.
export const LOCAL_HOST = /^(localhost|127(\.\d+){3}|\[?::1\]?|0\.0\.0\.0|host\.docker\.internal)$/i;
const DB_ARGS = /\$\{?\w*(URL|DSN|HOST|DATABASE|CONN)\w*|(?:postgres(?:ql)?|mysql|mariadb):\/\/(?:[^@\s'"/]*@)?([^:/\s'"?]+)|(?:^|\s)(?:-h\s*|--host[=\s]+|PGHOST=)['"]?([^\s'"]+)/gi;
const ghWrites = args => {
  const pos = args.split(/\s+/).filter(a => a && !a.startsWith('-')), [group = '', sub = ''] = pos;
  if (group === 'api') return /(^|\s)(-X\s*|--method[=\s]+)(?!GET(\s|$))\S/i.test(args) || /(^|\s)(-[fF]\S*|--field|--raw-field|--input)(?=[\s=]|$)/.test(args);
  return (group === 'auth' && /(^|\s)(--show-token|-t)(\s|$)/.test(args))
    || (pos.length > 0 && !/^(search|browse|help|version|completion|status)$/.test(group) && !/^(view|list|ls|status|diff|checks|watch|download|clone)$/.test(sub));
};
const apiWrite = full => /\s(-X\s*|--request[=\s]+|--method[=\s]+)(POST|PUT|PATCH|DELETE)\b|\s(-d|--data\S*|-F|--form|--json|-T|--upload-file|--post-data|--post-file|--body-data|--body-file)(\s|=)|(^|\s)(POST|PUT|PATCH|DELETE)\s/i.test(` ${full}`);
const remoteDb = (args, full) => [...full.matchAll(DB_ARGS)].some(m => !m[2] && !m[3] || !LOCAL_HOST.test(m[2] || m[3]));
export const DANGER = [
  { id: 'live-supabase', label: 'supabase db push', gate: true, cli: /^supabase$/, what: 'changing the live Supabase project (only local supabase commands run here)',
    allow: /^(start|stop|status|init|gen\s+types|migration\s+(new|list|up)|db\s+(diff|reset|lint)|test\s+db|functions\s+(new|serve))(\s|$)/,
    block: /--(linked|db-url|project-ref|remote)\b/ },
  { id: 'live-database', label: 'remote psql or pg_dump', gate: true, cli: /^(psql|pg_dump|pg_dumpall|pg_restore|pgcli|mysql|mysqldump)$/, what: 'a database client pointed at a non-local database', test: remoteDb },
  { id: 'live-prisma', label: 'prisma migrate deploy', gate: true, cli: /^prisma$/, what: 'prisma resetting, deploying to or writing the database in .env',
    block: /^(migrate\s+(reset|deploy|resolve)|db\s+execute)\b|^db\s+push\b.*--(accept-data-loss|force-reset)\b/ },
  { id: 'live-drizzle', label: 'drizzle-kit push', gate: true, cli: /^drizzle-kit$/, what: 'drizzle-kit writing the database in .env', block: /^(push|drop|migrate|up)\b/ },
  { id: 'live-neon', label: 'neonctl delete or reset', gate: true, cli: /^(neonctl|neon)$/, what: 'deleting, resetting or restoring a Neon project, branch or database', block: /\b(delete|reset|restore|set-default|set-primary)\b/ },
  { id: 'live-vercel', label: 'vercel deploy', gate: true, cli: /^vercel$/, what: 'Vercel deploys, deletes or env changes',
    allow: /^(logs?|ls|list|inspect|env\s+(ls|list)|whoami|help|dev|build|link|switch|(project|domains|dns|certs|teams)\s+(ls|list))(\s|$)/, block: /--prod\b/ },
  { id: 'live-clasp', label: 'clasp push', gate: true, cli: /^clasp$/, what: 'pushing or deploying an Apps Script project', allow: /^(status|pull|open\S*|logs|list|ls|clone|login|logout|show-file-status|help)(\s|$)/ },
  { id: 'live-firebase', label: 'firebase deploy', gate: true, cli: /^firebase$/, what: 'Firebase deploys or live data changes',
    allow: /^(emulators:\S+|serve|login\S*|logout|projects:list|use|init|help|apps:list|functions:(log|shell)|setup:emulators:\S+)(\s|$)/ },
  { id: 'live-wrangler', label: 'wrangler deploy', gate: true, cli: /^wrangler$/, what: 'Cloudflare deploys, secrets or remote data', block: /^(deploy|publish|delete|rollback|secret|versions\s+deploy|triggers\s+deploy)\b|--remote\b/ },
  { id: 'live-gradle', label: 'gradle publish', gate: true, cli: /^(gradle|gradlew)$/, what: 'publishing a build', block: /(^|\s)([\w-]*:)*(publish(?!ToMavenLocal)\w*|uploadArchives|closeAndReleaseRepository)(\s|$)/ },
  { id: 'publish', label: 'npm publish', gate: true, cli: /^(npm|pnpm|yarn|cargo|twine|uv|poetry|flit|hatch|gem)$/, what: 'publishing a package',
    block: /^(\+\S+\s+)?(npm\s+)?(publish|unpublish|yank|owner|deprecate|dist-tag|upload|push)\b(?!.*--dry-run)/ },
  { id: 'gh-write', label: 'gh writes', cli: /^gh$/, test: ghWrites,
    what: 'gh writing to GitHub (read-only here: view, list, status, diff, checks, api GET). No PRs in this workflow; push with git after Kim\'s "I authorize"' },
  { id: 'rustup-run', label: 'rustup run', cli: /^rustup$/, what: 'rustup running a program or adding a toolchain from a path (it runs outside the sandbox: only component, target and toolchain install, update and show here)',
    allow: /^(component\s+(add|list)|target\s+(add|list)|toolchain\s+(install|list)|update|show|--version|-V|which)(\s|$)/ },
  { id: 'docker', label: 'docker', gate: true, cli: /^(docker|podman|docker-compose|nerdctl)$/, allow: /^(compose\s+)?(ps|images|version|info|logs|inspect|stats|top)(\s|$)/,
    what: 'docker (it runs outside the sandbox with Kim\'s access; local Supabase is `supabase start`)' },
  { id: 'live-api', label: 'curl to hosting APIs', gate: true, cli: /^(curl|wget|http|https|xh)$/, what: 'writing to a hosting or database API',
    test: (args, full) => /api\.vercel\.com|api\.supabase\.(com|io)|\.supabase\.co\/(rest|auth|storage|functions)|(console|api)\.neon\.tech|googleapis\.com|api\.netlify\.com/.test(full) && apiWrite(full) },
  { id: 'github-api', label: 'curl to the GitHub API', cli: /^(curl|wget|http|https|xh)$/, what: 'writing to the GitHub API (no PRs here; push with git after Kim\'s "I authorize")',
    test: (args, full) => /api\.github\.com|uploads\.github\.com/.test(full) && apiWrite(full) },
];
// Connector (MCP) tools behind the same one gate: live database writes, deploys, database branches, reversible project changes and
// deletes. They are not in the native deny or ask lists (a hook's allow never lifts those); the guard's matcher routes them and it
// allows them only with Kim's signed "I authorize". Money, credentials, secrets, DNS and project deletes stay in settings.json deny.
export const GATED_GROUPS = {
  'live SQL and migrations': ['execute_sql', 'apply_migration', 'run_sql*', 'complete_database_migration'],
  deploys: ['deploy*', 'create_deployment', 'request_promote', 'request_rollback', 'assign_alias', 'start_rolling_release', 'approve_rolling_release_stage', 'complete_rolling_release'],
  'database branches': ['create_branch', 'merge_branch', 'rebase_branch', 'reset_*', 'restore_*', 'finalize_*'],
  'project changes': ['create_project', 'pause_project', 'suspend_*', 'set_*', 'update_project*', 'run_notebook', 'complete_query_tuning'],
  deletes: ['*delete*'],
};
export const GATED_TOOLS = Object.values(GATED_GROUPS).flat();
const globRe = g => g.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*');
// The hook matcher for these tools (settings.json must hold it; a test checks), and the gated glob a tool name hits, or ''.
export const GATED_MATCHER = `mcp__.*__(${GATED_TOOLS.map(globRe).join('|')})`;
export const gatedTool = name => {
  const t = (String(name).match(/^mcp__.+?__(.+)$/) || [])[1];
  return (t && GATED_TOOLS.find(g => new RegExp(`^${globRe(g)}$`).test(t))) || '';
};
