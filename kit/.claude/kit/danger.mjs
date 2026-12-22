// Live systems: commands that deploy, delete or change a live service, a database or GitHub. The guard blocks (rule `id`) a
// program matching `cli` (also after npx, pnpm dlx, bunx...) whose arguments are not on its `allow` list, match `block`, or
// make `test(args, full)` true (full = the segment with its quoted text). One entry per service.
const LOCAL_HOST = /^(localhost|127(\.\d+){3}|\[?::1\]?|0\.0\.0\.0|host\.docker\.internal)$/i;
const DB_ARGS = /\$\{?\w*(URL|DSN|HOST|DATABASE|CONN)\w*|(?:postgres(?:ql)?|mysql|mariadb):\/\/(?:[^@\s'"/]*@)?([^:/\s'"?]+)|(?:^|\s)(?:-h\s*|--host[=\s]+|PGHOST=)['"]?([^\s'"]+)/gi;
const ghWrites = args => {
  const pos = args.split(/\s+/).filter(a => a && !a.startsWith('-')), [group = '', sub = ''] = pos;
  if (group === 'api') return /(^|\s)(-X\s*|--method[=\s]+)(?!GET(\s|$))\S/i.test(args) || /(^|\s)(-[fF]\S*|--field|--raw-field|--input)(?=[\s=]|$)/.test(args);
  return (group === 'auth' && /(^|\s)(--show-token|-t)(\s|$)/.test(args))
    || (pos.length > 0 && !/^(search|browse|help|version|completion|status)$/.test(group) && !/^(view|list|ls|status|diff|checks|watch|download|clone)$/.test(sub));
};
const remoteDb = (args, full) => [...full.matchAll(DB_ARGS)].some(m => !m[2] && !m[3] || !LOCAL_HOST.test(m[2] || m[3]));
export const DANGER = [
  { id: 'live-supabase', cli: /^supabase$/, what: 'changing the live Supabase project (only local supabase commands run here)',
    allow: /^(start|stop|status|init|gen\s+types|migration\s+(new|list)|db\s+(diff|reset|lint)|test\s+db|functions\s+(new|serve))(\s|$)/,
    block: /--(linked|db-url|project-ref)\b/ },
  { id: 'live-database', cli: /^(psql|pg_dump|pg_dumpall|pg_restore|pgcli|mysql|mysqldump)$/, what: 'a database client pointed at a non-local database', test: remoteDb },
  { id: 'live-prisma', cli: /^prisma$/, what: 'prisma resetting, deploying to or writing the database in .env',
    block: /^(migrate\s+(reset|deploy|resolve)|db\s+execute)\b|^db\s+push\b.*--(accept-data-loss|force-reset)\b/ },
  { id: 'live-drizzle', cli: /^drizzle-kit$/, what: 'drizzle-kit writing the database in .env', block: /^(push|drop|migrate|up)\b/ },
  { id: 'live-neon', cli: /^(neonctl|neon)$/, what: 'deleting, resetting or restoring a Neon project, branch or database', block: /\b(delete|reset|restore|set-default|set-primary)\b/ },
  { id: 'live-vercel', cli: /^vercel$/, what: 'Vercel deploys, deletes or env changes',
    allow: /^(logs?|ls|list|inspect|env\s+(ls|list)|whoami|help|dev|build|link|switch|(project|domains|dns|certs|teams)\s+(ls|list))(\s|$)/, block: /--prod\b/ },
  { id: 'live-clasp', cli: /^clasp$/, what: 'pushing or deploying an Apps Script project', allow: /^(status|pull|open\S*|logs|list|ls|clone|login|logout|show-file-status|help)(\s|$)/ },
  { id: 'live-firebase', cli: /^firebase$/, what: 'Firebase deploys or live data changes',
    allow: /^(emulators:\S+|serve|login\S*|logout|projects:list|use|init|help|apps:list|functions:(log|shell)|setup:emulators:\S+)(\s|$)/ },
  { id: 'live-wrangler', cli: /^wrangler$/, what: 'Cloudflare deploys, secrets or remote data', block: /^(deploy|publish|delete|rollback|secret|versions\s+deploy|triggers\s+deploy)\b|--remote\b/ },
  { id: 'live-gradle', cli: /^(gradle|gradlew)$/, what: 'publishing a build', block: /(^|\s)([\w-]*:)*(publish(?!ToMavenLocal)\w*|uploadArchives|closeAndReleaseRepository)(\s|$)/ },
  { id: 'publish', cli: /^(npm|pnpm|yarn|cargo|twine|uv|poetry|flit|hatch|gem)$/, what: 'publishing a package',
    block: /^(\+\S+\s+)?(npm\s+)?(publish|unpublish|yank|owner|deprecate|dist-tag|upload|push)\b(?!.*--dry-run)/ },
  { id: 'gh-write', cli: /^gh$/, test: ghWrites,
    what: 'gh writing to GitHub (read-only here: view, list, status, diff, checks, api GET). No PRs in this workflow; push with git after Kim\'s "I authorize"' },
  { id: 'rustup-run', cli: /^rustup$/, what: 'rustup running a program or adding a toolchain from a path (it runs outside the sandbox: only component, target and toolchain install, update and show here)',
    allow: /^(component\s+(add|list)|target\s+(add|list)|toolchain\s+(install|list)|update|show|--version|-V|which)(\s|$)/ },
  { id: 'docker', cli: /^(docker|podman|docker-compose|nerdctl)$/, allow: /^(compose\s+)?(ps|images|version|info|logs|inspect|stats|top)(\s|$)/,
    what: 'docker (it runs outside the sandbox with Kim\'s access; local Supabase is `supabase start`)' },
  { id: 'live-api', cli: /^(curl|wget|http|https|xh)$/, what: 'writing to a hosting, database or GitHub API',
    test: (args, full) => /api\.vercel\.com|api\.supabase\.(com|io)|\.supabase\.co\/(rest|auth|storage|functions)|(console|api)\.neon\.tech|api\.github\.com|googleapis\.com|api\.netlify\.com/.test(full)
      && /\s(-X\s*|--request[=\s]+|--method[=\s]+)(POST|PUT|PATCH|DELETE)\b|\s(-d|--data\S*|-F|--form|--json|-T|--upload-file|--post-data|--post-file|--body-data|--body-file)(\s|=)|(^|\s)(POST|PUT|PATCH|DELETE)\s/i.test(` ${full}`) },
];
