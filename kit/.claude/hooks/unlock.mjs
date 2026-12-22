// Signed unlocks, shared by prompt.mjs (the only writer, on Kim's own message), guard.mjs and the push gate: Kim's "I authorize"
// and /project-setup unlocks live outside the repo in ~/.config/project-setup-kit/auth/<repo>/<session>.json, HMAC-signed with
// ~/.config/project-setup-kit/unlock.key. A file in the repo, a copied file or a wrong signature unlocks nothing. The home folder
// comes from the account (os.userInfo), never $HOME; on the Mac the sandbox keeps Claude's commands from the key. KIT_UNLOCK_DIR
// (hook tests) is honored by the hooks only, never by the push gate (it runs inside Claude's command and environment).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const home = () => { try { return os.userInfo().homedir; } catch { return os.homedir(); } };
// How long an unlock and a session note last, the one home of these numbers (guard, push gate, status line, session lock).
export const LIFE = { authorizeMin: 30, setupMin: 120, sessionMin: 180 };
export const baseDir = ({ allowEnv = false } = {}) => (allowEnv && process.env.KIT_UNLOCK_DIR) || path.join(home(), '.config', 'project-setup-kit');
export const repoId = root => {
  let real = root;
  try { real = fs.realpathSync(root); } catch {}
  return crypto.createHash('sha256').update(real).digest('hex').slice(0, 16);
};
const safe = sid => String(sid || '').replace(/[^\w-]/g, '_') || 'none';

export function key(base, create) {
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
export function write(root, data, opts = {}) {
  const base = baseDir(opts), repo = repoId(root);
  const dir = path.join(base, 'auth', repo);
  const file = path.join(dir, `${safe(data.session)}.json`);
  if (!data.setupAt && !data.authorizeAt) { try { fs.rmSync(file, { force: true }); } catch {} return; }
  const k = key(base, true);
  if (!k) return;
  const u = { session: data.session, setupAt: data.setupAt || null, authorizeAt: data.authorizeAt || null };
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, JSON.stringify({ ...u, sig: mac(k, repo, u) }), { mode: 0o600 });
  for (const f of fs.readdirSync(dir)) { // other sessions' unlocks expire by time; drop old files
    const p = path.join(dir, f);
    try { if (p !== file && Date.now() - fs.statSync(p).mtimeMs > LIFE.sessionMin * 60000) fs.rmSync(p, { force: true }); } catch {}
  }
}

const verified = (k, repo, u) => !!(k && u && typeof u.session === 'string' && sameMac(u.sig, mac(k, repo, u)));

// Guard: this session's unlock, or {} when there is none or it is not genuine.
export function read(root, session, opts = {}) {
  const base = baseDir(opts), repo = repoId(root), k = key(base, false);
  let u = null;
  try { u = JSON.parse(fs.readFileSync(path.join(base, 'auth', repo, `${safe(session)}.json`), 'utf8')); } catch {}
  return verified(k, repo, u) && u.session === session ? u : {};
}

// Push gate: every genuine unlock for this repo (git does not say which Claude session pushed).
export function readAll(root, opts = {}) {
  const base = baseDir(opts), repo = repoId(root), k = key(base, false), dir = path.join(base, 'auth', repo);
  let files = [];
  try { files = fs.readdirSync(dir); } catch {}
  return files.map(f => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { return null; } })
    .filter(u => verified(k, repo, u));
}

