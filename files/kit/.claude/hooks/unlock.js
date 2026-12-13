// Signed unlocks (project-setup v6.9), shared by prompt.js, guard.js and scripts/push-gate.mjs.
// Kim's "I authorize" and /project-setup unlocks live OUTSIDE the repo, in ~/.config/project-setup-kit/auth/<repo>/<session>.json,
// each signed (HMAC-SHA256) with ~/.config/project-setup-kit/unlock.key. Only the prompt hook writes them, and only on Kim's own
// message. A file in the repo (the old .claude/state/auth/), a copied file, or a file with a wrong signature unlocks nothing.
// The home folder comes from the account (os.userInfo), never from $HOME, so a command cannot point the check somewhere else.
// On Kim's Mac the sandbox (settings.local.json) keeps Claude's own commands from reading the key or writing that folder.
// KIT_UNLOCK_DIR moves the folder for the hook tests; only the hooks honor it (Claude Code sets their environment, not
// Claude), never the push gate (git runs it inside Claude's command, whose environment Claude controls).
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const home = () => { try { return os.userInfo().homedir; } catch { return os.homedir(); } };
const baseDir = ({ allowEnv = false } = {}) => (allowEnv && process.env.KIT_UNLOCK_DIR) || path.join(home(), '.config', 'project-setup-kit');
const repoId = root => {
  let real = root;
  try { real = fs.realpathSync(root); } catch {}
  return crypto.createHash('sha256').update(real).digest('hex').slice(0, 16);
};
const safe = sid => String(sid || '').replace(/[^\w-]/g, '_') || 'none';

function key(base, create) {
  const file = path.join(base, 'unlock.key');
  try { const k = fs.readFileSync(file, 'utf8').trim(); if (/^[0-9a-f]{64}$/.test(k)) return k; } catch {}
  if (!create) return '';
  try {
    fs.mkdirSync(base, { recursive: true, mode: 0o700 });
    fs.writeFileSync(file, crypto.randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' });
  } catch {}
  try { const k = fs.readFileSync(file, 'utf8').trim(); return /^[0-9a-f]{64}$/.test(k) ? k : ''; } catch { return ''; }
}

const payload = (repo, u) => [repo, u.session, u.setupAt || 0, u.authorizeAt || 0].join('|');
const mac = (k, repo, u) => crypto.createHmac('sha256', Buffer.from(k, 'hex')).update(payload(repo, u)).digest('hex');
const sameMac = (a, b) => typeof a === 'string' && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

// Prompt hook only. data = { session, setupAt, authorizeAt }; nothing set = the file is removed.
function write(root, data, opts = {}) {
  const base = baseDir(opts), repo = repoId(root);
  const dir = path.join(base, 'auth', repo);
  const file = path.join(dir, `${safe(data.session)}.json`);
  if (!data.setupAt && !data.authorizeAt) { try { fs.rmSync(file, { force: true }); } catch {} return; }
  const k = key(base, true);
  if (!k) return;
  const u = { session: data.session, setupAt: data.setupAt || null, authorizeAt: data.authorizeAt || null };
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, JSON.stringify({ ...u, sig: mac(k, repo, u) }), { mode: 0o600 });
  for (const f of fs.readdirSync(dir)) { // other sessions' unlocks expire by time; drop files older than 3 hours
    const p = path.join(dir, f);
    try { if (p !== file && Date.now() - fs.statSync(p).mtimeMs > 3 * 60 * 60 * 1000) fs.rmSync(p, { force: true }); } catch {}
  }
}

const verified = (k, repo, u) => !!(k && u && typeof u.session === 'string' && sameMac(u.sig, mac(k, repo, u)));

// Guard: this session's unlock, or {} when there is none or it is not genuine.
function read(root, session, opts = {}) {
  const base = baseDir(opts), repo = repoId(root), k = key(base, false);
  let u = null;
  try { u = JSON.parse(fs.readFileSync(path.join(base, 'auth', repo, `${safe(session)}.json`), 'utf8')); } catch {}
  return verified(k, repo, u) && u.session === session ? u : {};
}

// Push gate: every genuine unlock for this repo (git does not say which Claude session pushed).
function readAll(root, opts = {}) {
  const base = baseDir(opts), repo = repoId(root), k = key(base, false), dir = path.join(base, 'auth', repo);
  let files = [];
  try { files = fs.readdirSync(dir); } catch {}
  return files.map(f => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { return null; } })
    .filter(u => verified(k, repo, u));
}

module.exports = { baseDir, repoId, key, write, read, readAll };
