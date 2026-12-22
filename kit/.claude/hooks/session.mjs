#!/usr/bin/env node
// SessionStart hook (Kim's Mac and cloud sessions); `--end` is the SessionEnd hook. What it prints is Claude's context.
// Sets Kim as the git author, says when the repo's kit is behind the installed one, empties old trash, turns on .githooks/,
// notes this session for the session lock (and warns about another open session), and in the cloud installs what the repo
// needs (packages, crates, Go modules, git hooks, Playwright browser). Safe to re-run.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { readJson, readText, cmpVersion } from '../kit/lib.mjs';
import { LIFE } from './unlock.mjs';

const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const cloud = process.env.CLAUDE_CODE_REMOTE === 'true';
const ACTIVE_MS = LIFE.sessionMin * 60000; // a quiet session (or one that crashed) no longer counts after this
const sessionsDir = path.join(root, '.claude/state/sessions');
const sidFile = sid => path.join(sessionsDir, `${String(sid).replace(/[^\w-]/g, '_')}.json`);
const run = (cmd, args, timeout = 300000) => spawnSync(cmd, args, { cwd: root, encoding: 'utf8', timeout, stdio: ['ignore', 'pipe', 'pipe'] });
const stdoutOf = (cmd, args) => String(run(cmd, args).stdout || '').trim();
const has = f => fs.existsSync(path.join(root, f));
const tail = (r, n) => String(r.stderr || r.error || '').slice(-n);

// The hook input (session id) comes on stdin. Run by hand there is none: never wait for it longer than a second.
let raw = '', started = false;
const begin = () => { if (started) return; started = true; let input = {}; try { input = JSON.parse(raw); } catch {} main(input); };
if (process.stdin.isTTY) begin();
else { process.stdin.on('data', d => (raw += d)).on('end', begin).on('error', begin); setTimeout(begin, 1000).unref(); }

function identity(out) {
  const id = readJson(path.join(root, '.claude/identity.json'), null);
  if (!id || !id.name || !id.email) { out.push('WARNING: .claude/identity.json missing, so commits may not be authored by Kim. Tell Kim to run /project-setup update.'); return; }
  run('git', ['config', 'user.name', id.name]); // local config wins over a global one (the cloud default "Claude")
  run('git', ['config', 'user.email', id.email]);
  if (cloud) run('git', ['config', 'commit.gpgsign', 'false']); // Claude's signing key would mark Kim's commits Unverified
  out.push(`Git author for this repo: ${id.name} <${id.email}>. Commit and PR text: no Co-Authored-By, Claude-Session or "Generated with" lines.`);
}

// Only a notice: the repo changes when Kim runs /project-setup update, never in the middle of a session's work.
function kitVersion(out) {
  const installed = readText(path.join(os.homedir(), '.claude/skills/project-setup/VERSION')).trim();
  const here = String(readJson(path.join(root, '.claude/kit.json')).version || '');
  if (installed && (!here || cmpVersion(here, installed) < 0))
    out.push(`Kit ${here ? `v${here}` : '(older than v6)'} here, v${installed} installed: tell Kim in one line to run /project-setup update when he is ready (never update the kit yourself).`);
}

// Cloud mode (toolkit tracked by git): plans and notes must be committed, or the other machine never sees them.
function uncommittedNotes(out) {
  if (!stdoutOf('git', ['ls-files', '.claude/memory'])) return;
  const paths = ['.scratch', '.claude/memory', 'CLAUDE.md', 'GLOSSARY.md', 'docs/adr', 'docs/agents'];
  const pending = stdoutOf('git', ['status', '--porcelain', '--untracked-files=all', '--', ...paths]).split('\n').filter(Boolean);
  if (pending.length) out.push(`Uncommitted plans/notes (${pending.length}): ${pending.slice(0, 8).map(l => l.slice(3)).join(', ')}${pending.length > 8 ? ', ...' : ''}. Commit them before other work: \`git add ${paths.join(' ')}\` (only paths that exist), then \`git commit -m "plan: save plans and notes"\`.`);
}

function cloudSetup(out) {
  if (has('package.json')) {
    const [pm, args] = has('pnpm-lock.yaml') ? ['pnpm', ['install', '--frozen-lockfile']] : has('yarn.lock') ? ['yarn', ['install', '--frozen-lockfile']]
      : ['npm', [has('package-lock.json') ? 'ci' : 'install', '--no-audit', '--no-fund']];
    if (has('node_modules')) out.push('Cloud: dependencies already installed.');
    else {
      const r = run(pm, args, 480000);
      out.push(r.status === 0 ? `Cloud: installed dependencies (${pm}).` : `Cloud: dependency install FAILED (${pm} exit ${r.status}). Run it yourself and read the error: ${tail(r, 300)}`);
    }
    // Husky sets core.hooksPath in "prepare"; without it the commit checks would not run.
    if (has('.husky') && !stdoutOf('git', ['config', '--get', 'core.hooksPath'])) run('npx', ['--no-install', 'husky'], 60000);
  }
  const cargoToml = ['Cargo.toml', 'src-tauri/Cargo.toml'].find(has);
  if (cargoToml) { // fetch the crates now, so the first check does not stall on downloads
    const v = run('cargo', ['--version'], 30000);
    if (v.error || v.status !== 0) out.push('Cloud: cargo NOT found, so the Rust checks cannot run. Kim adds to the environment setup script: curl -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal -c clippy,rustfmt');
    else {
      const r = run('cargo', ['fetch', '--manifest-path', cargoToml], 480000);
      out.push(r.status === 0 ? `Cloud: Rust crates fetched (${String(v.stdout).trim()}).` : `Cloud: cargo fetch FAILED. Likely the network allowlist: crates.io, index.crates.io, static.crates.io. ${tail(r, 200)}`);
    }
  }
  if (has('go.mod')) {
    const r = run('go', ['mod', 'download'], 480000);
    out.push(r.status === 0 ? 'Cloud: Go modules downloaded.' : `Cloud: go mod download FAILED (or go is missing): ${tail(r, 200)}`);
  }
  const hooksPath = stdoutOf('git', ['config', '--get', 'core.hooksPath']);
  out.push(hooksPath ? `Cloud: git hooks active (${hooksPath}).` : `Cloud: git hooks NOT active. Run ${has('.husky') ? '`npx husky`' : 'the setup update (/project-setup update)'} before committing.`);
  if (has('node_modules/@playwright/test')) {
    const r = run('npx', ['--no-install', 'playwright', 'install', 'chromium'], 240000);
    out.push(r.status === 0 ? 'Cloud: Playwright Chromium ready.'
      : 'Cloud: Playwright browser download FAILED. Likely the environment network allowlist: Kim adds cdn.playwright.dev, playwright.download.prss.microsoft.com and playwright.azureedge.net (Custom access + default list). Until then skip e2e and say so in the end report.');
  }
  out.push('Cloud: no .env files here. Test settings come from the cloud environment variables (dev database and fake test account only).');
  const branch = stdoutOf('git', ['symbolic-ref', '--short', 'HEAD']);
  const backup = readJson(path.join(root, '.claude/git.json')).cloudBackupPush === true;
  out.push(`Cloud branch: ${branch || 'unknown'}. Commit here (no PRs). ${backup ? 'After each commit, push this branch as a backup (allowed without asking).' : 'Do not push until Kim says "I authorize"; unpushed work is lost if this VM is reclaimed, so remind Kim at the end.'} When Kim says "ship it, I authorize": git fetch origin main && git rebase origin/main && git push origin HEAD:main (rebase conflict: stop and tell Kim).`);
}

// Session lock: two Claude sessions in one folder edit the same files and mix their commits (each cloud session has its own clone).
async function sessionLock(out, sid) {
  fs.mkdirSync(sessionsDir, { recursive: true });
  const now = Date.now(), others = [];
  for (const f of fs.readdirSync(sessionsDir)) {
    const p = path.join(sessionsDir, f), s = readJson(p);
    if (s.session === sid) continue;
    if (!s.session || now - (s.seenAt || 0) > ACTIVE_MS) fs.rmSync(p, { force: true });
    else others.push(s);
  }
  const mine = readJson(sidFile(sid));
  fs.writeFileSync(sidFile(sid), JSON.stringify({ ...mine, session: sid, startedAt: mine.startedAt || now, seenAt: now, warned: others.map(o => o.session) }));
  let own = false; // this session's own /deliver run resuming is not a second session
  try { own = (await import('../kit/cmd/run.mjs')).ownsRun(root, sid); } catch {}
  if (others.length && !own) {
    const ago = Math.round((now - Math.max(...others.map(o => o.seenAt))) / 60000);
    out.push(`Session lock: ${others.length} other Claude session(s) open on this folder (last active ${ago} min ago). Before other work, tell Kim in one line: two sessions in one folder edit the same files and mix their commits; close the other one, or say "go anyway". /deliver, /feature and /fix wait for that answer.`);
  }
}

async function main(input) {
  const sid = input.session_id || '';
  if (process.argv.includes('--end')) { // SessionEnd: this session is gone, drop its note
    if (sid) try { fs.rmSync(sidFile(sid), { force: true }); } catch {}
    process.exit(0);
  }
  const out = [];
  identity(out);
  if (!cloud) try { kitVersion(out); } catch {}
  // Trash: drop items older than a day (sessions without a commit, e.g. a grill or spec in local mode).
  if (has('.claude/kit/kit.mjs')) run(process.execPath, ['.claude/kit/kit.mjs', 'trash', '--empty', '--older-than', '24', '--quiet'], 60000);
  uncommittedNotes(out);
  // .githooks/ is the kit's hook folder in repos without Husky; core.hooksPath is local config, so every clone needs it.
  if (has('.githooks') && !has('.husky')) {
    const cur = stdoutOf('git', ['config', '--get', 'core.hooksPath']);
    if (cur !== '.githooks') { run('git', ['config', 'core.hooksPath', '.githooks']); out.push(`Git hooks: turned on (.githooks/${cur ? `, was ${cur}` : ''}).`); }
  }
  if (cloud) cloudSetup(out);
  if (sid) try { await sessionLock(out, sid); } catch {}
  if (input.source === 'compact') try { // after a compaction: where this session's /deliver run stands
    const r = await import('../kit/cmd/run.mjs'), own = r.activeRun(root, sid);
    if (own) out.push(`Run in progress: ${own.folder}, next: ${r.nextOf(own.run).text.split('\n')[0]}. Carry on: node .claude/kit/kit.mjs run status.`);
  } catch {}
  console.log(out.join('\n'));
  process.exit(0);
}
