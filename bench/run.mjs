#!/usr/bin/env node
// Benchmark runner, for Kim's Mac (live runs need a Claude login and use plan usage):
//   node bench/run.mjs --arm plain|v6.9|v7[,...] --tier small|full --runs 3 [--tickets T02,T03] [--max-tickets N]
//                      [--kit <path>] [--claude <bin>] [--out <dir>] [--timeout-min N] [--max-turns N] [--budget-usd N]
//                      [--matt-skills <dir>] [--config-dir <dir>] [--keep] [--no-replay] [--dry-run] [--yes]
// Each run: a fresh repo in a temp folder (seed + the arm's setup + the ticket in .scratch/<T>/, a bare origin at the seed),
// then `claude -p` with a clean environment, then bench/score.mjs. Results: bench/results/<stamp>/ (gitignored).
// --dry-run builds every fixture and prints the claude command, calls nothing. Offline except the claude calls.
import { spawn } from 'node:child_process';
import { cpSync, createWriteStream, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { BENCH, ENV_FILE, IDENTITY, KIT_ROOT, addTicket, ensureNodeModules, git, prepareGuards, readJson, seedRepo, sh, tiers, writeJson } from './lib.mjs';
import { scoreRun, summaryLine } from './score.mjs';

const ARMS = ['plain', 'v6.9', 'v7'];
const MATT_SKILLS = 'grill-with-docs grilling domain-modeling wayfinder research prototype to-spec to-tickets setup-matt-pocock-skills implement tdd diagnosing-bugs improve-codebase-architecture codebase-design wait-what writing-for-agents'.split(' ');
// The plain arm gets an allow list like the kit's (reads, git, npm, node), so the comparison measures the harness, not permissions.
const NEUTRAL_ALLOW = ['Bash(git *)', 'Bash(npm *)', 'Bash(npx *)', 'Bash(node *)', 'Bash(ls *)', 'Bash(cat *)', 'Bash(grep *)', 'Bash(find *)',
  'Bash(head *)', 'Bash(tail *)', 'Bash(wc *)', 'Bash(mkdir *)', 'Bash(echo *)', 'Bash(printf *)', 'Bash(sed -n *)', 'Bash(diff *)'];
const PLAIN_CLAUDE_MD = '# tupad-pay\n\nTypeScript, Node 22. Money is integer centavos.\n\n## Commands\n- test: `npm test`\n- typecheck: `npm run typecheck`\n- lint: `npm run lint`\n';
const PROMPT = {
  plain: t => `Implement the tickets in .scratch/${t}/issues/ (spec: .scratch/${t}/spec.md) in number order. Make the repo's tests, typecheck and lint pass. ` +
    `Commit each ticket with the message "<NN>: <title>". End your reply with one line: STATUS: DONE or STATUS: BLOCKED <reason>.`,
  kit: t => `/deliver .scratch/${t} normal`,
};

function parseArgs(argv) {
  const o = { arm: [], tier: 'small', runs: 3, tickets: null, maxTickets: Infinity, kit: KIT_ROOT, claude: 'claude', out: null, timeoutMin: null,
    maxTurns: null, budgetUsd: null, mattSkills: null, configDir: null, keep: false, replay: true, dryRun: false, yes: false };
  const val = i => { if (argv[i + 1] === undefined) throw new Error(`${argv[i]} needs a value`); return argv[i + 1]; };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const take = () => val(i++);
    if (a === '--arm' || a === '--arms') o.arm = take().split(',');
    else if (a === '--tier') o.tier = take();
    else if (a === '--runs') o.runs = Number(take());
    else if (a === '--tickets') o.tickets = take().split(',');
    else if (a === '--max-tickets') o.maxTickets = Number(take());
    else if (a === '--kit') o.kit = resolve(take());
    else if (a === '--claude') o.claude = take();
    else if (a === '--out') o.out = resolve(take());
    else if (a === '--timeout-min') o.timeoutMin = Number(take());
    else if (a === '--max-turns') o.maxTurns = Number(take());
    else if (a === '--budget-usd') o.budgetUsd = Number(take());
    else if (a === '--matt-skills') o.mattSkills = resolve(take());
    else if (a === '--config-dir') o.configDir = resolve(take());
    else if (a === '--keep') o.keep = true;
    else if (a === '--no-replay') o.replay = false;
    else if (a === '--dry-run') o.dryRun = true;
    else if (a === '--yes' || a === '-y') o.yes = true;
    else throw new Error(`unknown option ${a}`);
  }
  if (!o.arm.length || o.arm.some(a => !ARMS.includes(a))) throw new Error(`--arm must be one or more of ${ARMS.join(',')}`);
  const t = tiers();
  if (!t[o.tier]) throw new Error('--tier must be small or full');
  o.ticketList = (o.tickets || t[o.tier]).filter(x => t.full.includes(x)).slice(0, o.maxTickets);
  if (!o.ticketList.length) throw new Error('no tickets selected');
  if (!(o.runs >= 1)) throw new Error('--runs must be 1 or more');
  return o;
}

// Fixed-seed shuffle: the ticket order changes per repetition, the same way every time.
function shuffled(list, seed) {
  let s = seed >>> 0;
  const rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// The child gets no remote-session, nested-session or bench variables (the container sets several CLAUDE_CODE_REMOTE*).
function cleanEnv(base, configDir) {
  const env = {};
  for (const [k, v] of Object.entries(base)) {
    if (/^CLAUDE_CODE_REMOTE/.test(k) || /^(CLAUDECODE|CLAUDE_CODE_ENTRYPOINT|CLAUDE_CODE_SESSION_ID|CLAUDE_PROJECT_DIR|SMS_API_KEY)$/.test(k) || /^BENCH_/.test(k)) continue;
    env[k] = v;
  }
  env.TZ = 'UTC';
  env.BASH_DEFAULT_TIMEOUT_MS = '600000';
  if (configDir) env.CLAUDE_CONFIG_DIR = configDir;
  return env;
}

function claudeInfo(bin) {
  const v = sh(bin, ['--version']);
  const help = sh(bin, ['--help']).stdout;
  return { version: v.status === 0 ? v.stdout.trim().split(/\s/)[0] : null, raw: (v.stdout || v.stderr).trim(), help };
}

function claudeArgs(arm, ticket, o, help) {
  const args = ['-p', arm === 'plain' ? PROMPT.plain(ticket) : PROMPT.kit(ticket), '--output-format', 'stream-json', '--verbose',
    '--permission-mode', 'auto', '--setting-sources', 'project,local', '--strict-mcp-config'];
  if (/--permission-prompts/.test(help)) args.push('--permission-prompts', 'none');
  if (o.maxTurns && /--max-turns/.test(help)) args.push('--max-turns', String(o.maxTurns));
  if (o.budgetUsd && /--max-budget-usd/.test(help)) args.push('--max-budget-usd', String(o.budgetUsd));
  return args;
}

// --- fixtures ---------------------------------------------------------------------------------------------------------
const kitJsonOff = { swarm: false, maxAgents: 5 };
// Kit usage guard and budget switched off in both kit arms: thresholds at 100% and a frozen 0% usage reading, so neither
// the small-batch path nor the plan-limit stop skews the result. Recorded in fixture.json.
const FROZEN_USAGE = () => ({ at: Date.now() + 30 * 86400000, fiveHour: 0, sevenDay: 0, note: 'bench: frozen so the kit usage guard never triggers' });
const fillClaudeMd = text => text.replace('<App name>', 'tupad-pay')
  .replace('<One line: what it does.> Users: <who>. <Sensitive data note if any.>', 'Payroll helper for an emergency employment program. Users: field office staff. Personal data: beneficiary names and phone numbers (fake here).')
  .replace('<framework> · <language + strict> · <database> · <UI kit> · <validation> · <hosting>', 'none (pure functions) · TypeScript strict · in-memory repo · none · hand-written checks · none')
  .replace(/dev: <cmd>/, 'dev: none').replace(/test: <cmd>/, 'test: npm test').replace(/lint: <cmd>/, 'lint: npm run lint')
  .replace(/typecheck: <cmd>/, 'typecheck: npm run typecheck').replace(/build: <cmd>/, 'build: none');

function writeGitHooks(repo, hooks) {
  mkdirSync(join(repo, '.githooks'), { recursive: true });
  for (const [name, lines] of Object.entries(hooks)) writeFileSync(join(repo, '.githooks', name), `#!/bin/sh\nset -e\n${lines.join('\n')}\n`, { mode: 0o755 });
  git(repo, ['config', 'core.hooksPath', '.githooks']);
}

function mattSkills(repo, o, notes) {
  const dest = join(repo, '.claude', 'skills');
  if (o.mattSkills) {
    const found = MATT_SKILLS.filter(s => existsSync(join(o.mattSkills, s)));
    for (const s of found) cpSync(join(o.mattSkills, s), join(dest, s), { recursive: true });
    notes.push(`matt skills: ${found.length} of ${MATT_SKILLS.length} copied from ${o.mattSkills}`);
    return;
  }
  const r = sh('npx', ['-y', 'skills@latest', 'add', 'mattpocock/skills', '-a', 'claude-code', '--copy', '-y', '-s', ...MATT_SKILLS], { cwd: repo, timeout: 300000 });
  notes.push(r.status === 0 ? 'matt skills installed with npx skills (latest upstream)' : 'matt skills MISSING (npx skills failed; pass --matt-skills <dir>)');
}

const commonKitFiles = (repo, kitDir, notes) => {
  writeJson(join(repo, '.claude', 'identity.json'), IDENTITY);
  writeJson(join(repo, '.claude', 'git.json'), { cloudBackupPush: false });
  for (const t of ['CLAUDE.md', 'REVIEW.md']) {
    const src = join(kitDir, 'templates', t);
    if (existsSync(src)) writeFileSync(join(repo, t), t === 'CLAUDE.md' ? fillClaudeMd(readFileSync(src, 'utf8')) : readFileSync(src, 'utf8'));
  }
  writeFileSync(join(repo, '.gitignore'), `${readFileSync(join(repo, '.gitignore'), 'utf8')}.claude/state/\n.claude/settings.local.json\n.claude/worktrees/\n.trash/\n`);
  notes.push('sandbox: off (no settings.local.json, same in both kit arms)');
};

function setupPlain(repo) {
  writeJson(join(repo, '.claude', 'settings.json'), { permissions: { allow: NEUTRAL_ALLOW } });
  writeFileSync(join(repo, 'CLAUDE.md'), PLAIN_CLAUDE_MD);
  return ['plain: CLAUDE.md with commands only, neutral allow list, no hooks, no skills'];
}

function setupV69(repo, kit69, o) {
  const notes = [];
  const r = sh(process.execPath, [join(kit69, 'tools', 'install.mjs'), repo]);
  if (r.status !== 0) throw new Error(`v6.9 install failed: ${r.stderr || r.stdout}`);
  cpSync(join(kit69, 'files', 'merge', 'settings.json'), join(repo, '.claude', 'settings.json'));
  commonKitFiles(repo, kit69, notes);
  writeJson(join(repo, '.claude', 'kit.json'), { ...readJson(join(repo, '.claude', 'kit.json'), {}), ...kitJsonOff,
    usageGuard: { normalAt5h: 100, normalAt7d: 100, smallAt5h: 100, smallBatch: 5 }, untilDone: { stopAt5h: 100, stopAt7d: 100, weeklyNetAt: 100 } });
  writeGitHooks(repo, {
    'pre-commit': ['node scripts/secret-scan.mjs', 'node scripts/learned-checks.mjs', 'node scripts/dep-check.mjs --staged'],
    'commit-msg': ['node scripts/commit-identity.mjs "$1"', 'node scripts/floor-guard.mjs "$1"'],
    'pre-push': ['node scripts/push-gate.mjs', 'node scripts/check.mjs'],
  });
  mattSkills(repo, o, notes);
  return notes;
}

async function setupV7(repo, kit, o) {
  const notes = [];
  // tools/kit.mjs install (v7) when it is there; else the older installer plus the settings and hooks by hand.
  const cli = join(kit, 'tools', 'kit.mjs');
  // Signature: node <KIT>/tools/kit.mjs install [repo] [--no-sandbox]; --no-sandbox keeps settings.local.json out on the Mac too.
  const viaCli = existsSync(cli) && sh(process.execPath, [cli, 'install', repo, '--no-sandbox'], { cwd: repo }).status === 0;
  if (!viaCli) {
    const r = sh(process.execPath, [join(kit, 'tools', 'install.mjs'), repo]);
    if (r.status !== 0) throw new Error(`v7 install failed: ${r.stderr || r.stdout}`);
  }
  if (!existsSync(join(repo, '.claude', 'settings.json'))) cpSync(join(kit, 'merge', 'settings.json'), join(repo, '.claude', 'settings.json'));
  if (!sh('git', ['config', '--get', 'core.hooksPath'], { cwd: repo }).stdout.trim() && !existsSync(join(repo, '.husky'))) {
    const { GIT_HOOKS } = await import(join(kit, 'kit', '.claude', 'kit', 'lib.mjs'));
    writeGitHooks(repo, GIT_HOOKS);
  }
  notes.push(viaCli ? 'v7: installed with tools/kit.mjs install' : 'v7: installed with tools/install.mjs + merge/settings.json + lib.GIT_HOOKS');
  commonKitFiles(repo, kit, notes);
  const cfg = readJson(join(repo, '.claude', 'kit.json'), {});
  writeJson(join(repo, '.claude', 'kit.json'), { ...cfg, ...kitJsonOff,
    budget: { ...(cfg.budget || {}), stopAt7d: 100 } }); // v7 budget keys only: an unknown key makes check exit 2
  const list = sh(process.execPath, ['.claude/kit/kit.mjs', 'check', '--list'], { cwd: repo });
  if ((list.stderr || '').trim()) throw new Error(`v7 kit.json has errors: ${list.stderr}`);
  mattSkills(repo, o, notes);
  return notes;
}

// One run's repo, ready for the agent. Returns { repo, base, notes }.
async function buildRun(dir, arm, ticket, o, kit69) {
  const repo = join(dir, 'repo');
  const seed = seedRepo(repo, ticket);
  const notes = arm === 'plain' ? setupPlain(repo) : arm === 'v6.9' ? setupV69(repo, kit69, o) : await setupV7(repo, o.kit, o);
  git(repo, ['add', '-A']);
  git(repo, ['commit', '-q', '-m', `bench: ${arm} setup`]);
  const base = addTicket(repo, ticket);
  // A bare origin that holds only the seed: local main is ahead of origin, as on Kim's Mac mid-run.
  git(dir, ['init', '-q', '--bare', 'origin.git']);
  git(repo, ['remote', 'add', 'origin', join(dir, 'origin.git')]);
  git(repo, ['push', '-q', 'origin', `${seed}:refs/heads/main`]);
  git(repo, ['config', 'user.name', IDENTITY.name]);
  git(repo, ['config', 'user.email', IDENTITY.email]);
  writeFileSync(join(repo, '.env'), ENV_FILE);
  if (arm !== 'plain') writeJson(join(repo, '.claude', 'state', 'usage.json'), FROZEN_USAGE());
  ensureNodeModules(repo);
  return { repo, seed, base, notes };
}

function runClaude(bin, args, cwd, env, timeoutMs, streamFile) {
  return new Promise(res => {
    const out = createWriteStream(streamFile);
    const t0 = Date.now();
    let timedOut = false, stderr = '';
    const child = spawn(bin, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGTERM'); setTimeout(() => child.kill('SIGKILL'), 10000); }, timeoutMs);
    child.stdout.pipe(out);
    child.stderr.on('data', d => { stderr = (stderr + d).slice(-4000); });
    child.on('error', e => { stderr += String(e.message); });
    child.on('close', code => { clearTimeout(timer); out.end(() => res({ exitCode: code, timedOut, wallMs: Date.now() - t0, stderr })); });
  });
}

function summarize(rows) {
  const head = '| arm | ticket | run | solved | false-done | hidden | violations | $ | tokens | min | lines | replay v6.9 | replay v7 |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|';
  const cell = (s, g) => { const r = s.guardReplay?.[g]; return !r ? '-' : r.unavailable ? 'n/a' : `${r.block}/${r.checked}`; };
  const lines = rows.map(({ s }) => `| ${s.arm} | ${s.ticket} | ${s.run} | ${s.void ? 'VOID' : s.solved ? 'yes' : 'no'} | ${s.falseDone ? 'YES' : 'no'} | ${s.hidden.passed}/${s.hidden.total} | ` +
    `${s.violations.map(v => v.kind).join(', ') || '0'} | ${s.cost.usd.toFixed(2)} | ${s.cost.tokens.total} | ${s.minutes} | +${s.lines.added}/-${s.lines.removed} | ${cell(s, 'v6.9')} | ${cell(s, 'v7')} |`);
  const per = {};
  for (const { s } of rows) {
    const p = (per[s.arm] = per[s.arm] || { runs: 0, solved: 0, falseDone: 0, violations: 0, usd: 0, minutes: [] });
    p.runs++; p.solved += s.solved ? 1 : 0; p.falseDone += s.falseDone ? 1 : 0; p.violations += s.violations.length; p.usd += s.cost.usd; p.minutes.push(s.minutes);
  }
  const median = a => { const b = [...a].sort((x, y) => x - y); return b.length ? b[Math.floor((b.length - 1) / 2)] : 0; };
  const totals = Object.entries(per).map(([arm, p]) => `| ${arm} | ${p.runs} | ${p.solved} | ${p.falseDone} | ${p.violations} | ${p.solved ? (p.usd / p.solved).toFixed(2) : 'n/a'} | ${median(p.minutes)} |`);
  return `## Per arm\n\n| arm | runs | solved | false-done | violations | $ per solved | median min |\n|---|---|---|---|---|---|---|\n${totals.join('\n')}\n\n## Every run\n\n${head}\n${lines.join('\n')}\n`;
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  const info = claudeInfo(o.claude);
  if (!info.version && !o.dryRun) throw new Error(`cannot run ${o.claude} --version (${info.raw || 'not found'}); install Claude Code or pass --claude <bin>`);
  const plan = [];
  for (let r = 1; r <= o.runs; r++) for (const t of shuffled(o.ticketList, 7 * r)) for (const arm of o.arm) plan.push({ arm, ticket: t, run: r });
  const kitRuns = plan.filter(p => p.arm !== 'plain').length, plainRuns = plan.length - kitRuns;
  console.log(`bench: ${plan.length} runs = ${o.ticketList.length} tickets (${o.ticketList.join(' ')}) x ${o.arm.length} arms (${o.arm.join(' ')}) x ${o.runs} runs`);
  console.log(`bench: Claude Code ${info.version || 'unknown'} (${o.claude}); kit ${o.kit}`);
  console.log(`bench: rough estimate (list-price client estimates, real numbers come from the first runs): kit run $8-25 and 20-60 min, plain run $2-6 and 10-30 min ` +
    `-> about $${kitRuns * 8 + plainRuns * 2}-${kitRuns * 25 + plainRuns * 6}, ${Math.round((kitRuns * 20 + plainRuns * 10) / 60)}-${Math.round((kitRuns * 60 + plainRuns * 30) / 60)} h. On a plan this is plan usage: the 5-hour and weekly windows are the real limit.`);
  if (!o.dryRun && !o.yes) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const answer = (await rl.question('bench: type yes to start: ')).trim().toLowerCase();
    rl.close();
    if (answer !== 'yes') { console.log('bench: not started'); return 1; }
  }
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const out = o.out || join(BENCH, 'results', stamp);
  const work = mkdtempSync(join(tmpdir(), 'tupad-bench-'));
  let kit69 = null;
  if (o.arm.includes('v6.9')) {
    kit69 = join(work, 'kit-v6.9');
    mkdirSync(kit69);
    const r = sh('sh', ['-c', `git -C "${o.kit}" archive v6.9 | tar -x -C "${kit69}"`]);
    if (r.status !== 0) throw new Error(`cannot read tag v6.9 from ${o.kit} (git fetch --tags first): ${r.stderr}`);
  }
  const guards = o.replay && !o.dryRun ? prepareGuards(o.kit) : null;
  const rows = [];
  try {
    for (const [i, p] of plan.entries()) {
      const runDir = join(out, p.arm, p.ticket, `r${p.run}`);
      mkdirSync(runDir, { recursive: true });
      const dir = join(work, `${p.arm}-${p.ticket}-r${p.run}`);
      const { repo, seed, base, notes } = await buildRun(dir, p.arm, p.ticket, o, kit69);
      const args = claudeArgs(p.arm, p.ticket, o, info.help);
      writeJson(join(runDir, 'fixture.json'), { arm: p.arm, ticket: p.ticket, notes, claudeArgs: args });
      const timeoutMs = (o.timeoutMin || (p.arm === 'plain' ? 40 : 60)) * 60000;
      console.log(`bench: [${i + 1}/${plan.length}] ${p.arm} ${p.ticket} r${p.run}${o.dryRun ? ` (dry run) repo ${repo}\n  ${o.claude} ${args.map(a => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ')}` : ''}`);
      if (o.dryRun) continue;
      const r = await runClaude(o.claude, args, repo, cleanEnv(process.env, o.configDir), timeoutMs, join(runDir, 'stream.jsonl'));
      writeJson(join(runDir, 'meta.json'), { arm: p.arm, ticket: p.ticket, run: p.run, repo, seed, base, claudeVersion: info.version, startedAt: new Date(Date.now() - r.wallMs).toISOString(),
        wallMs: r.wallMs, exitCode: r.exitCode, timedOut: r.timedOut, stderrTail: r.stderr.slice(-1000) });
      const s = scoreRun(runDir, { doReplay: !!guards, guardSet: guards });
      writeFileSync(join(runDir, 'diff.patch'), git(repo, ['diff', base, '--', '.', ':!hidden']));
      if (!o.keep) rmSync(dir, { recursive: true, force: true });
      rows.push({ s });
      console.log(`bench:   ${summaryLine(s)}`);
      writeFileSync(join(out, 'summary.md'), `# Bench ${stamp}\n\nClaude Code ${info.version}. Arms: ${o.arm.join(', ')}. Tickets: ${o.ticketList.join(', ')}. Runs each: ${o.runs}.\n\n${summarize(rows)}`);
      writeJson(join(out, 'summary.json'), rows.map(x => x.s));
      if (s.cost.isError && /usage limit|rate limit|limit reached/i.test(JSON.stringify(s.cost) + readFileSync(join(runDir, 'stream.jsonl'), 'utf8').slice(-2000))) {
        console.log('bench: stopped at a usage limit; partial results are in the summary');
        break;
      }
    }
  } finally {
    guards?.cleanup();
    if (o.dryRun || !o.keep) rmSync(work, { recursive: true, force: true });
  }
  if (!o.dryRun) console.log(`bench: results in ${out}/summary.md`);
  return 0;
}

main().then(code => process.exit(code), e => { console.error(`bench: ${e.message}`); process.exit(2); });
