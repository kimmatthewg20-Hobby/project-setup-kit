// Secret scan: pre-commit check on staged files. Blocks keys, tokens and .env files; decodes JWTs, so a Supabase service-role
// key is caught however it is written. AI notes (.claude/, .scratch/) are committed in cloud mode, so they are scanned too.
// There is no in-line waiver: a false alarm is Kim's to commit (CI also runs gitleaks).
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

export async function main(argv) {
  const RULES = [
    [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'private key'],
    [/\bsk-(ant-|proj-|live-)?[A-Za-z0-9_-]{20,}/, 'API secret key (sk-...)'],
    [/\b(sk|rk)_live_[A-Za-z0-9]{16,}/, 'Stripe live key'],
    [/\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_[A-Za-z0-9_]{30,}/, 'GitHub token'],
    [/\bAKIA[0-9A-Z]{16}\b/, 'AWS access key'],
    [/\bsbp_[a-f0-9]{30,}|\bsb_secret_[A-Za-z0-9_-]{20,}/, 'Supabase secret or access token'],
    [/\bxox[abpr]-[A-Za-z0-9-]{10,}/, 'Slack token'],
    [/\b(postgres(ql)?|mysql|mongodb(\+srv)?):\/\/[^\s:@/]+:[^\s@/]{6,}@/, 'database URL with a password'],
    [/\b(password|passwd|secret|api[_-]?key|access[_-]?token)\b\s*[:=]\s*['"][^'"\s]{12,}['"]/i, 'hard-coded secret value'],
  ];
  const BLOCKED_FILE = /(^|\/)\.env(\.(?!example$)[\w.-]+)?$|\.(pem|key|p12|pfx)$|(^|\/)id_(rsa|ed25519)$/;

  const staged = git(['diff', '--cached', '--name-only', '--diff-filter=ACMR'], { throws: true }).split('\n').filter(Boolean);
  const problems = [];
  for (const file of staged) {
    if (BLOCKED_FILE.test(file)) { problems.push(`${file}: secret file must never be committed`); continue; }
    const text = git(['show', `:${file}`]);
    if (text === null) continue;
    if (text.includes('\u0000')) continue; // binary
    text.split('\n').forEach((line, i) => {
      const what = RULES.find(([re]) => re.test(line))?.[1] || jwtRole(line);
      if (what) problems.push(`${file}:${i + 1}: ${what}`);
    });
  }
  if (problems.length) {
    console.error(['Secret scan blocked this commit (never print the value; move it to .env.local or the environment):',
      ...problems.map(p => `  - ${p}`)].join('\n'));
    exit(1);
  }
  exit(0);
  return 0;
}
