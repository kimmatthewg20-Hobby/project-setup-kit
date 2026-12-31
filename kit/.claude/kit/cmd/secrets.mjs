// Secret scan of the staged files (pre-commit):   node .claude/kit/kit.mjs secrets
// Blocks keys, tokens and .env files; decodes JWTs, so a Supabase service-role key is caught however it is written.
// .claude/ and .scratch/ are scanned too. No in-line waiver: a false alarm is Kim's to commit (CI also runs gitleaks).
// One known false alarm is left out: a test database URL in a CI workflow (.github/workflows/) whose host is this machine (localhost,
// a loopback IP) or a service container (a name with no dot). Such a database lives only inside the CI job.
import { exit, git } from '../lib.mjs';

// A JWT whose payload says it is a Supabase admin key (role service_role or supabase_admin), or null.
const jwtRole = line => {
  for (const m of line.matchAll(/\beyJ[A-Za-z0-9_-]{8,}\.(eyJ[A-Za-z0-9_-]{8,})\.[A-Za-z0-9_-]*/g)) {
    let role = '';
    try { role = JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8')).role; } catch {}
    if (/^(service_role|supabase_admin)$/.test(role)) return `Supabase ${role} key (a JWT)`;
  }
  return null;
};

// <name>_live_|_secret_|_prod_ then 16+ key characters (e.g. an SMS gateway's live key). The tail must look random (a long
// part with letters and digits, or mixed case), so snake_case names like is_live_streaming_enabled_flag pass.
const namedKey = line => {
  for (const m of line.matchAll(/\b[A-Za-z][A-Za-z0-9]*_(live|secret|prod)_([A-Za-z0-9_]{16,})/g))
    if (m[2].split('_').some(s => (s.length >= 8 && /\d/.test(s) && /[A-Za-z]/.test(s)) || (s.length >= 16 && /[a-z]/.test(s) && /[A-Z]/.test(s))))
      return `${m[1]} API key (<name>_${m[1]}_...)`;
  return null;
};

// Every database URL on the line points at a database inside the CI job (see the top); only in a workflow file.
const DB_URL = /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?):\/\/[^\s:@/]+:[^\s@/]{6,}@(\[[^\]]*\]|[^\s:/?#'"]*)/g;
const CI_HOST = /^(localhost|127(\.\d{1,3}){3}|\[::1\]|0\.0\.0\.0|[a-z][a-z0-9_-]*)$/i;
export const ciTestDb = (file, line) => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(file)
  && [...line.matchAll(DB_URL)].every(m => CI_HOST.test(m[1]));

const RULES = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'private key'],
  [/\bsk-(ant-|proj-|live-)?[A-Za-z0-9_-]{20,}/, 'API secret key (sk-...)'],
  [/\b(sk|rk)_live_[A-Za-z0-9]{16,}/, 'Stripe live key'],
  [/\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_[A-Za-z0-9_]{30,}/, 'GitHub token'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'AWS access key'],
  [/\bsbp_[a-f0-9]{30,}|\bsb_secret_[A-Za-z0-9_-]{20,}/, 'Supabase secret or access token'],
  [/\bxox[abpr]-[A-Za-z0-9-]{10,}/, 'Slack token'],
  [/\b(postgres(ql)?|mysql|mongodb(\+srv)?):\/\/[^\s:@/]+:[^\s@/]{6,}@/, 'database URL with a password', (file, line) => ciTestDb(file, line)],
  [/\b(password|passwd|secret|api[_-]?key|access[_-]?token)\b\s*[:=]\s*['"][^'"\s]{12,}['"]/i, 'hard-coded secret value'],
];
const BLOCKED_FILE = /(^|\/)\.env(\.(?!example$)[\w.-]+)?$|\.(pem|key|p12|pfx)$|(^|\/)id_(rsa|ed25519)$/;

export async function main() {
  const staged = git(['diff', '--cached', '--name-only', '--diff-filter=ACMR'], { throws: true }).split('\n').filter(Boolean);
  const problems = [];
  for (const file of staged) {
    if (BLOCKED_FILE.test(file)) { problems.push(`${file}: secret file must never be committed`); continue; }
    const text = git(['show', `:${file}`]);
    if (text === null || text.includes('\u0000')) continue; // binary
    text.split('\n').forEach((line, i) => {
      const what = RULES.find(([re, , skip]) => re.test(line) && !(skip && skip(file, line)))?.[1] || jwtRole(line) || namedKey(line);
      if (what) problems.push(`${file}:${i + 1}: ${what}`);
    });
  }
  if (problems.length) {
    console.error(['Secret scan blocked this commit (never print the value; move it to .env.local or the environment):',
      ...problems.map(p => `  - ${p}`),
      'A false alarm (no real secret there) is a kit bug: write a kit failure report (node .claude/kit/kit.mjs bug --help); the commit stays Kim\'s.'].join('\n'));
    exit(1);
  }
  return 0;
}
