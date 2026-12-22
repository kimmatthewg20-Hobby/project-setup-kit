#!/usr/bin/env node
// UserPromptSubmit hook. It also fires on scheduled tasks, subagent reports and messages from other sessions, so only Kim's
// own typed text counts: quoted blocks (pasted text, notifications, relays) are cut before looking for "I authorize",
// /project-setup, autogrill or "go anyway" (the guard also refuses scheduled or relayed prompts that carry them).
// Writes this session's signed unlock (unlock.mjs: ~/.config/project-setup-kit, outside the repo), which the guard and the push
// gate check. One file per session, so a message in another Claude session on this repo never clears this session's unlock:
//   authorizeAt - Kim's CURRENT message says "I authorize": push + protected edits, this message only (cleared by the next one)
//   setupAt     - Kim started /project-setup: protected edits + identity setup for 2 hours in this session, so his
//                 answers to setup questions do not cancel it
// Session lock: refreshes this session's note in .claude/state/sessions/ and, while another Claude session is open on
// this folder, says so once and makes /deliver, /feature and /fix wait until Kim says "go anyway".
// Autogrill (v6.2): a message that STARTS with "autogrill" (or /feature autogrill) asks Claude to answer the grill and
// wayfinder questions itself, then build in swarm mode. Only this hook sees Kim's own words, so the line it prints is the
// proof: the word "autogrill" in a file, a web page or tool output never starts an autogrill run.
// Then prints the one-line Router reminder.
import fs from 'node:fs';
import path from 'node:path';
import * as unlock from './unlock.mjs';
let raw = '';
process.stdin.on('data', d => (raw += d)).on('end', async () => {
  let input = {};
  try { input = JSON.parse(raw); } catch {}
  const all = String(input.prompt || input.user_prompt || '');
  // Kim's own words: everything outside quoted or relayed blocks (an unclosed block runs to the end of the message).
  const text = all.replace(/<(pasted_content|task-notification|system-reminder|cross-session-message|coordinator-relay)\b[^>]*>[\s\S]*?(<\/\1\s*>|$)|\[SYSTEM NOTIFICATION[\s\S]*$/gi, ' ');
  const session = input.session_id || '';
  const root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
  const dir = path.join(root, '.claude/state/auth'); // before v6.9
  const legacyFile = path.join(root, '.claude/state/auth.json');

  const authorize = /\bi\s+authori[sz]e\b/i.test(text) && !/\b(not|n't|never)\s+authori[sz]e\b/i.test(text);
  // Typed (/project-setup, /anthropic-skills:project-setup) or expanded (<command-name>...project-setup</command-name>).
  const setup = /(^\s*|<command-name>\s*)\/?(?:[\w-]+:)?project-setup\b/i.test(text);

  // "autogrill: a, b", "autogrill continue export", "/feature autogrill a", or the expanded slash command. Not a question.
  const ag = text.match(/^\s*autogrill\b\s*:?\s*([\s\S]*)$/i)
    || text.match(/^\s*\/(?:[\w-]+:)?feature\s+autogrill\b\s*:?\s*([\s\S]*)$/i)
    || text.match(/<command-name>\s*\/?(?:[\w-]+:)?feature\s*<\/command-name>\s*(?:<command-args>\s*)?autogrill\b\s*:?\s*([\s\S]*?)(?:<\/command-args>[\s\S]*)?$/i);
  const agArgs = ag ? ag[1].trim() : '';
  const autogrill = !!ag && agArgs !== '' && !/^\?/.test(agArgs);

  const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
  // v6.9: the unlock is signed and kept outside the repo (unlock.mjs). Kits before v6.9 kept it in .claude/state/auth/, where a
  // script could write it; those files unlock nothing now and are removed here.
  const prev = unlock.read(root, session, { allowEnv: true });
  const next = { session, setupAt: setup ? Date.now() : prev.setupAt || null, authorizeAt: authorize ? Date.now() : null };
  let saved = true;
  try { unlock.write(root, next, { allowEnv: true }); } catch { saved = false; }
  if ((next.setupAt || next.authorizeAt) && unlock.read(root, session, { allowEnv: true }).session !== session) saved = false;
  try { fs.rmSync(legacyFile, { force: true }); fs.rmSync(dir, { recursive: true, force: true }); } catch {}

  const lock = [];
  try { // session lock (session.mjs writes the first note; this keeps it fresh)
    const sdir = path.join(root, '.claude/state/sessions');
    const mineFile = path.join(sdir, `${String(session).replace(/[^\w-]/g, '_') || 'none'}.json`);
    fs.mkdirSync(sdir, { recursive: true });
    const now = Date.now();
    const mine = readJson(mineFile) || { session, startedAt: now, warned: [] };
    const others = fs.readdirSync(sdir).map(f => readJson(path.join(sdir, f)) || {})
      .filter(s => s.session && s.session !== session && now - (s.seenAt || 0) < 3 * 60 * 60 * 1000);
    if (/\bgo anyway\b/i.test(text)) mine.goAnyway = true;
    const fresh = others.filter(o => !(mine.warned || []).includes(o.session));
    const build = autogrill || /(^\s*\/(?:[\w-]+:)?|<command-name>\s*\/?(?:[\w-]+:)?)(deliver|feature|fix)\b/i.test(text);
    let own = false; // this session's own /deliver run (kit.mjs run: auto-continue, weekly resume, /deliver <its folder>)
    try { own = (await import('../kit/cmd/run.mjs')).ownsRun(root, session, text); } catch {}
    if (others.length && !mine.goAnyway && !own && (fresh.length || build))
      lock.push(`Session lock: another Claude session is open on this folder. ${build ? 'Do not start deliver, feature or fix: ' : ''}Tell Kim in one line to close the other session, or to say "go anyway" (two sessions in one folder edit the same files and mix commits).`);
    mine.warned = [...new Set([...(mine.warned || []), ...others.map(o => o.session)])];
    fs.writeFileSync(mineFile, JSON.stringify({ ...mine, session, seenAt: now }));
  } catch {}

  let kit = {};
  try { kit = JSON.parse(fs.readFileSync(path.join(root, '.claude/kit.json'), 'utf8')); } catch {}
  const swarm = kit.swarm === true ? ` Swarm mode: independent jobs run on up to ${kit.maxAgents || 5} workers at once, each in its own worktree (deliver skill > Swarm mode).` : '';
  const lines = [...lock, `Router: pick the route for this prompt from CLAUDE.md > Router (the tier the task needs; big reads go to Explore; a new feature goes to the feature skill, a bug to the fix skill; move up a tier only after an unexpected failure). State it in one line.${swarm}`];
  if (autogrill) lines.push(`Autogrill (hook-confirmed: Kim's own message): run the feature skill in autogrill mode (feature skill > Autogrill) on: ${agArgs.replace(/\s+/g, ' ').slice(0, 400)}. Answer every grill and wayfinder question yourself, build in swarm mode with the usage guard on, never push.`);
  if ((authorize || setup) && !saved) lines.push(`Unlock NOT saved: ${unlock.baseDir()} could not be written, so pushes and protected edits stay blocked. Tell Kim in one line (check that folder's owner and permissions).`);
  if (authorize) lines.push('Kim authorized git push (no force) and protected-file edits for this message only.');
  if (setup) lines.push('Protected toolkit files are unlocked for this /project-setup run (2 hours, this session). Never push during setup.');
  console.log(lines.join('\n'));
});
