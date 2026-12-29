// Push gate, first line of the pre-push hook:   node .claude/kit/kit.mjs push-gate   (refs on stdin, as git gives them)
// 1) A push started by Claude Code (lib.isClaude) needs Kim's "I authorize" from the last 30 minutes: the signed unlock that
//    only the prompt hook writes, outside the repo (hooks/unlock.mjs). On the Mac sandbox this is a lock; elsewhere GitHub
//    rulesets are the lock and this catches mistakes. Opt-in exception: a cloud session backing up its own claude/... branch
//    (.claude/git.json {"cloudBackupPush": true}).
//    A push started by another coding agent (Codex, Cursor, Gemini CLI...: lib.otherAgent) is refused: no "I authorize" exists
//    there, so Kim pushes that work himself.
// 2) Every pushed commit is authored and committed by Kim (.claude/identity.json) with no AI attribution line, Kim's too.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { exit, readJson, git, isClaude, otherAgent, hasAiLine } from '../lib.mjs';

export async function main(argv) {
  const fail = msg => { console.error(`Push gate: ${msg}`); exit(1); };
  let stdin = '';
  try { stdin = readFileSync(0, 'utf8'); } catch {}
  const refs = stdin.split('\n').filter(Boolean).map(l => l.split(' ')); // <local ref> <local sha> <remote ref> <remote sha>
  const ZERO = /^0+$/;

  const fromClaude = isClaude(); // its variables, or a Claude Code process among the push's parents (lib.mjs)

  if (fromClaude) {
    let unlock = null;
    try { unlock = await import(pathToFileURL(join(process.cwd(), '.claude/hooks/unlock.mjs')).href); } catch {}
    if (!unlock) fail('.claude/hooks/unlock.mjs is missing, so no "I authorize" can be checked. Kim: run /project-setup update, or push yourself.');
    const authorized = unlock.readAll(process.cwd()).some(a => typeof a.authorizeAt === 'number' && Date.now() - a.authorizeAt < unlock.LIFE.authorizeMin * 60000); // no LIFE (an old unlock.mjs): NaN, never authorized
    const backup = process.env.CLAUDE_CODE_REMOTE === 'true' && readJson('.claude/git.json').cloudBackupPush === true
      && refs.length > 0 && refs.every(([, , remoteRef]) => /^refs\/heads\/claude\/[\w.\/-]+$/.test(remoteRef || ''));
    if (!authorized && !backup) fail(`Claude may push only after Kim says "I authorize" (in the last ${unlock.LIFE.authorizeMin} minutes). Kim can always push himself, from his own terminal.`);
  } else {
    // Another agent has no "I authorize": only Claude Code's prompt hook writes one. Kim pushes himself.
    const agent = otherAgent();
    if (agent) fail(`this push comes from another AI agent (${agent}). Only Kim pushes work done there, from his own terminal.`);
  }

  const id = readJson('.claude/identity.json');
  const log = range => git(['log', '--format=%H%x1f%an%x1f%ae%x1f%cn%x1f%ce%x1f%B%x1e', ...range], { throws: true });
  const problems = [];
  for (const [, localSha, , remoteSha] of refs) {
    if (!localSha || ZERO.test(localSha)) continue; // deleting a remote ref (the guard blocks that for Claude)
    let out = '';
    try { out = log(ZERO.test(remoteSha || '0') ? [localSha, '--not', '--remotes'] : [`${remoteSha}..${localSha}`]); }
    catch { try { out = log([localSha, '--not', '--remotes']); } catch { continue; } }
    for (const rec of out.split('\x1e').map(r => r.trim()).filter(Boolean)) {
      const [sha, an, ae, cn, ce, body] = rec.split('\x1f');
      const short = sha.slice(0, 7);
      if (id.email && ae.toLowerCase() !== id.email.toLowerCase()) problems.push(`${short} author is ${an} <${ae}>`);
      if (id.email && ce.toLowerCase() !== id.email.toLowerCase()) problems.push(`${short} committer is ${cn} <${ce}>`);
      if (hasAiLine(body || '')) problems.push(`${short} has an AI attribution line`);
    }
  }
  if (problems.length)
    fail(`only Kim (${id.email}) may appear on GitHub, so these commits stay local:\n  - ${[...new Set(problems)].slice(0, 20).join('\n  - ')}\n`
      + 'Claude: stop and tell Kim. Kim: fix them with /project-setup help, "GitHub shows only you".');
  return 0;
}
