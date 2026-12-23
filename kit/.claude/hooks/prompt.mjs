#!/usr/bin/env node
// UserPromptSubmit hook. It also fires on scheduled tasks, subagent reports and relayed messages, so only Kim's own typed
// text counts: quoted blocks (pasted text, notifications, relays) are cut before looking for "I authorize", /project-setup,
// autogrill or "go anyway". It writes this session's signed unlock outside the repo (unlock.mjs), which the guard and the
// push gate check: authorizeAt = this message says "I authorize" (push + protected edits, this message only); setupAt = Kim
// started /project-setup (protected edits for 2 hours in this session). It keeps the session lock note fresh and holds
// /deliver, /feature and /fix while another session is open on the folder, until Kim says "go anyway". A message that starts
// with "autogrill" gets a hook-confirmed line: the word in a file, page or tool output never starts an autogrill run.
import fs from 'node:fs';
import path from 'node:path';
import * as unlock from './unlock.mjs';

const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
// Typed (/deliver, /plugin:deliver) or expanded (<command-name>/deliver) slash commands; /project-setup also without the slash.
const SETUP = /(^\s*|<command-name>\s*)\/?(?:[\w-]+:)?project-setup\b/i;
const BUILD = /(^\s*\/(?:[\w-]+:)?|<command-name>\s*\/?(?:[\w-]+:)?)(deliver|feature|fix)\b/i;

// "autogrill: a, b", "autogrill continue export", "/feature autogrill a", or the expanded slash command; not a question.
function autogrillArgs(text) {
  const m = text.match(/^\s*autogrill\b\s*:?\s*([\s\S]*)$/i)
    || text.match(/^\s*\/(?:[\w-]+:)?feature\s+autogrill\b\s*:?\s*([\s\S]*)$/i)
    || text.match(/<command-name>\s*\/?(?:[\w-]+:)?feature\s*<\/command-name>\s*(?:<command-args>\s*)?autogrill\b\s*:?\s*([\s\S]*?)(?:<\/command-args>[\s\S]*)?$/i);
  const args = m ? m[1].trim() : '';
  return args && !args.startsWith('?') ? args : '';
}

// Session lock (session.mjs writes the first note; this keeps it fresh). Returns the warning line, or ''.
async function sessionLock(root, session, text, build) {
  const dir = path.join(root, '.claude/state/sessions');
  const mineFile = path.join(dir, `${String(session).replace(/[^\w-]/g, '_') || 'none'}.json`);
  fs.mkdirSync(dir, { recursive: true });
  const now = Date.now();
  const mine = readJson(mineFile) || { session, startedAt: now, warned: [] };
  const others = fs.readdirSync(dir).map(f => readJson(path.join(dir, f)) || {})
    .filter(s => s.session && s.session !== session && now - (s.seenAt || 0) < unlock.LIFE.sessionMin * 60000);
  if (/\bgo anyway\b/i.test(text)) mine.goAnyway = true;
  const fresh = others.some(o => !(mine.warned || []).includes(o.session));
  let own = false; // this session's own /deliver run (auto-continue, weekly resume, /deliver <its folder>)
  try { own = (await import('../kit/cmd/run.mjs')).ownsRun(root, session, text); } catch {}
  mine.warned = [...new Set([...(mine.warned || []), ...others.map(o => o.session)])];
  fs.writeFileSync(mineFile, JSON.stringify({ ...mine, session, seenAt: now }));
  if (!others.length || mine.goAnyway || own || !(fresh || build)) return '';
  return `Session lock: another Claude session is open on this folder. ${build ? 'Do not start deliver, feature or fix: ' : ''}Tell Kim in one line to close the other session, or to say "go anyway" (two sessions in one folder edit the same files and mix commits).`;
}

let raw = '';
process.stdin.on('data', d => (raw += d)).on('end', async () => {
  let input = {};
  try { input = JSON.parse(raw); } catch {}
  // Kim's own words: everything outside quoted or relayed blocks (an unclosed block runs to the end of the message).
  const text = String(input.prompt || input.user_prompt || '')
    .replace(/<((?!command-)[a-z][\w-]*)\b[^>]*>[\s\S]*?(<\/\1\b[^>]*>|$)|\[SYSTEM NOTIFICATION[\s\S]*$/gi, ' ') // any tagged block: pastes, notifications, relays, agent reports
    .replace(/```[\s\S]*?(```|$)|`[^`\n]*`|"[^"\n]*"|\u201c[^\u201d\n]*\u201d/g, ' ') // quoted or code text: a report quoting "push it, I authorize"
    .replace(/^\s*>.*$/gm, ' '); // > quoted lines
  const session = input.session_id || '';
  const root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();

  const authorize = /\bi\s+authori[sz]e\b/i.test(text) && !/\b(not|n't|never)\s+authori[sz]e\b/i.test(text);
  const setup = SETUP.test(text);
  const agArgs = autogrillArgs(text);

  const opts = { allowEnv: true };
  const next = { session, setupAt: setup ? Date.now() : unlock.read(root, session, opts).setupAt || null, authorizeAt: authorize ? Date.now() : null };
  let saved = true;
  try { unlock.write(root, next, opts); } catch { saved = false; }
  if ((next.setupAt || next.authorizeAt) && unlock.read(root, session, opts).session !== session) saved = false;
  // Kits before v6.9 kept unlocks in the repo, where a script could write them; they unlock nothing now.
  try { fs.rmSync(path.join(root, '.claude/state/auth.json'), { force: true }); fs.rmSync(path.join(root, '.claude/state/auth'), { recursive: true, force: true }); } catch {}

  const lines = [];
  const build = !!agArgs || BUILD.test(text);
  try { lines.push(await sessionLock(root, session, text, build)); } catch {}
  try { lines.push((await import('../kit/cmd/run.mjs')).heard(root, session, text, build)); } catch {} // pause or resume the Stop hook
  if (agArgs) lines.push(`Autogrill (hook-confirmed: Kim's own message): run the feature skill in autogrill mode (feature skill > Autogrill) on: ${agArgs.replace(/\s+/g, ' ').slice(0, 400)}. Answer every grill and wayfinder question yourself, then build; never push.`);
  if ((authorize || setup) && !saved) lines.push(`Unlock NOT saved: ${unlock.baseDir()} could not be written, so pushes and protected edits stay blocked. Tell Kim in one line (check that folder's owner and permissions).`);
  if (authorize) lines.push('Kim authorized git push (no force) and protected-file edits for this message only.');
  if (setup) lines.push(`Protected toolkit files are unlocked for this /project-setup run (${unlock.LIFE.setupMin / 60} hours, this session). Never push during setup.`);
  const out = lines.filter(Boolean).join('\n');
  if (out) console.log(out);
});
