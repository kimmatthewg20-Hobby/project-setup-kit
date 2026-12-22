// Ticket state for one /deliver run in <folder>/run.json, changed only through   node .claude/kit/kit.mjs run <sub> ...
//   start <folder> [--fresh]   a new run needs a green check --fast; records session, start commit, mode, issues/NN-*.md
//                              tickets (a folder with a run.json resumes it; --fresh starts over)
//   next [--batch N]           NN <title> per ticket, DONE, BLOCKED <why> or WAIT-WEEKLY <cron>
//   red <NN> [--check <file>]  check written and failing (--check locks its hash) · green <NN>: check passes (not if edited)
//   fail <NN> [--why …] [--rate-limit]   a failed round (blocked after loops.fixRounds); --rate-limit: no round, mode normal
//   done <NN> [--verified "<line>"] [--commit <sha>] · blocked <NN> --why "<reason>" · resume · status
//   finish <step>              a finish.md step done or skipped (next names the first open one; save needs report.md)
//   stop                       ends the run for Kim (the Stop hook lets go; /deliver <folder> starts it again)
//   cost <NN> <usd> <tokens> <minutes> · log <NN> [--type --tiers 2>3 --verify --tags --doubt --mutation]
// red, green and fail checkpoint the work (refs/kit/wip/<NN>); done with a commit drops it.
import { existsSync, readdirSync, readFileSync, writeFileSync, appendFileSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, dirname, basename, relative } from 'node:path';
import { exit, git, readJson, writeJson, parseArgs, settings, KIT_HOME } from '../lib.mjs';
import { checkpoint } from './swarm.mjs';

export const ACTIVE = '.claude/state/active-run.json';
export const USAGE = '.claude/state/usage.json';
const OPEN = new Set(['todo', 'red', 'green']);
const STATUS = /^(\*\*)?Status:(?:\*\*)?\s*([\w-]+).*$/m; // "Status: done" or to-tickets' "**Status:** ready-for-agent"
const pad = n => String(n).padStart(2, '0');
export const FINISH = ['mutation', 'review', 'debt', 'codemap', 'learned', 'verify', 'save']; // finish.md steps 1-7

export function problem(root, folder, text) {
  const file = folder ? join(root, folder, 'problems.md') : join(root, '.claude/state/problems.md');
  try { mkdirSync(dirname(file), { recursive: true }); appendFileSync(file, `- ${new Date().toISOString()} ${text}\n`); } catch {}
}

// The run this session owns, if any: { folder, run } or null.
export function activeRun(root, session) {
  const folder = readJson(join(root, ACTIVE), {}).folder;
  const run = folder ? readJson(join(root, folder, 'run.json'), null) : null;
  return run && session && run.session === session ? { folder, run } : null;
}
// Session lock (prompt hook): this session's own run resuming, or a "/deliver <folder>" prompt for a run this session owns.
export function ownsRun(root, session, prompt = '') {
  if (!session) return false;
  if (activeRun(root, session)) return true;
  const m = String(prompt).match(/^\s*\/(?:[\w-]+:)?deliver\s+(\S+)/) || String(prompt).match(/<command-name>\s*\/?(?:[\w-]+:)?deliver\s*<\/command-name>\s*(?:<command-args>\s*)?(\S+?)(?:<|\s|$)/);
  return !!m && readJson(join(root, m[1].replace(/\/+$/, ''), 'run.json'), {}).session === session;
}

// Kim's own words in the owning session (prompt hook): anything but a resume pauses the Stop hook for this run, so it never
// takes over his turns; "continue", /deliver, /feature or run start resumes it. Returns a line for Claude, or ''.
const RESUME = /\b(continue|continuing|keep going|go on|resume|carry on)\b/i;
const HALT = /\b(stop|pause|halt|cancel|abort|wait|hold on)\b|\b(don'?t|do not|never)\s+(continue|go on|resume)\b/i;
export function heard(root, session, text, kitCommand = false) {
  const own = activeRun(root, session);
  if (!own || !String(text).trim()) return '';
  const act = readJson(join(root, ACTIVE), {}), pause = HALT.test(text) || !(kitCommand || RESUME.test(text));
  if (!!act.paused === pause) return '';
  writeJson(join(root, ACTIVE), pause ? { ...act, paused: session } : { folder: act.folder });
  return pause ? `Run ${own.folder} paused: Kim spoke, so the Stop hook leaves this session alone. Answer him; the run goes on when he says continue or /deliver ${own.folder}.` : '';
}
export const paused = (root, session) => !!session && readJson(join(root, ACTIVE), {}).paused === session;

// One-shot CronCreate schedule (local time): after t, never on :00 or :30 (one-shots there can fire early).
export function cronAt(t) {
  const d = new Date(Math.ceil(t / 60000) * 60000);
  if (d.getMinutes() % 30 === 0) d.setMinutes(d.getMinutes() + 2);
  return { cron: `${d.getMinutes()} ${d.getHours()} ${d.getDate()} ${d.getMonth() + 1} *`, at: d.getTime() };
}

// The weekly limit binds: 7-day use at budget.stopAt7d or more and its reset still ahead (a passed reset is ignored).
export function weekly(usage, budget, now = Date.now()) {
  const pct = usage && usage.sevenDay, r = usage && Number(usage.sevenDayResets) * 1000;
  if (typeof pct !== 'number' || pct < budget.stopAt7d || !(r > now)) return null;
  return { ...cronAt(Math.max(r, now) + budget.resumeAfterMin * 60000), pct, resets: r };
}

// What comes next, from the state alone (no git, no checks): the Stop hook uses this too.
export function nextOf(run, { usage = {}, budget = readJson(join(KIT_HOME, 'defaults.json'), {}).budget, now = Date.now(), batch = 1 } = {}) {
  const byId = new Map(run.tickets.map(t => [t.id, t]));
  const open = run.tickets.filter(t => OPEN.has(t.status) || (t.status === 'done' && !t.commit));
  const ready = open.filter(t => t.deps.every(d => !byId.has(d) || (byId.get(d).status === 'done')));
  const count = s => run.tickets.filter(t => t.status === s).length;
  let end = null;
  if (!open.length) end = { kind: 'DONE', text: `DONE (${count('done')} done, ${count('blocked')} blocked${count('blocked') ? `: ${run.tickets.filter(t => t.status === 'blocked').map(t => t.id).join(', ')}` : ''})` };
  else if (!ready.length) {
    const t = open[0], waits = t.deps.filter(d => byId.get(d) && byId.get(d).status !== 'done');
    end = { kind: 'BLOCKED', text: `BLOCKED ${t.id} waits on ${waits.map(d => `${d} (${byId.get(d).status})`).join(', ')}` };
  }
  if (end) { // the tickets are over: the finish steps come next, each recorded, so none is lost to a cut-off or a compaction
    const step = FINISH.find(f => !(run.finishDone || []).includes(f));
    return step ? { kind: 'FINISH', step, text: `FINISH ${step} (${end.text}): finish.md step ${FINISH.indexOf(step) + 1}, then run finish ${step}` } : end;
  }
  const w = weekly(usage, budget, now);
  if (w) return { kind: 'WAIT-WEEKLY', text: `WAIT-WEEKLY ${w.cron} (weekly use ${w.pct}%, resets ${new Date(w.resets).toLocaleString()}): one one-shot CronCreate at this schedule with the prompt "/deliver ${run.folder}", then end the turn`, ...w };
  const n = run.mode === 'swarm' ? Math.max(1, batch) : 1;
  const pick = [...ready.filter(t => t.status !== 'todo'), ...ready.filter(t => t.status === 'todo')].slice(0, n); // in flight first
  return { kind: 'TICKET', tickets: pick, text: pick.map(t => `${t.id} ${t.title}${t.status === 'done' ? ` (marked done, no commit "${t.id}:" yet: rerun its check and commit it)` : ''}`).join('\n') };
}

// What counts as progress for the Stop hook: a ticket moved (status, round or commit). Reading state never counts.
export const progress = run => `${run.tickets.map(t => `${t.id}:${t.status}:${t.rounds || 0}:${t.commit || ''}`).join(' ')} ${(run.finishDone || []).join(',')}`;

// A finished slice folder (<feature>--NN-<slug>) of an automated /feature: the first slices.md row not done, or null
// (plan only, a blocked or needs-Kim slice, a "Stopped:" line, or every slice done).
export function openSlice(root, folder) {
  const m = basename(folder).match(/^(.+)--\d+-/), file = m && join(dirname(folder), m[1], 'slices.md');
  let text = '';
  try { text = readFileSync(join(root, file), 'utf8'); } catch { return null; }
  if (!/Mode:\s*(auto|autogrill)\b/.test(text) || /^Stopped:/mi.test(text)) return null;
  const rows = text.split('\n').filter(l => /^\|\s*\d+\s*\|/.test(l)).map(l => l.split('|').map(c => c.trim())).map(c => ({ id: c[1], status: c[4] || '' }));
  if (rows.some(r => /^(blocked|needs)/i.test(r.status))) return null;
  const r = rows.find(x => !/^done\b/i.test(x.status));
  return r ? { ...r, file, feature: m[1] } : null;
}

// Tickets: <folder>/issues/NN-<slug>.md. Title from the first heading, deps from a "Blocked by" line or section.
export function parseTickets(root, folder) {
  const dir = join(root, folder, 'issues');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(f => /^\d+-.+\.md$/.test(f)).sort((a, b) => parseInt(a, 10) - parseInt(b, 10)).map(f => {
    const text = readFileSync(join(dir, f), 'utf8'), id = f.match(/^\d+/)[0];
    const title = ((text.match(/^#\s+(.+)$/m) || [])[1] || f.replace(/^\d+-|\.md$/g, '').replace(/-/g, ' ')).replace(/^\d+\s*[:.-]\s*/, '').trim();
    const lines = text.split('\n'), i = lines.findIndex(l => /^[#*\s]*Blocked by\b/i.test(l));
    let block = i < 0 ? '' : lines[i].replace(/^[#*\s]*Blocked by\b[*:\s]*/i, '');
    if (i >= 0 && /^#/.test(lines[i])) for (let j = i + 1; j < lines.length && !/^#/.test(lines[j]); j++) block += ` ${lines[j]}`;
    const deps = [...new Set((block.match(/\b\d{1,3}\b/g) || []).map(d => d.padStart(id.length, '0')).filter(d => d !== id))];
    const status = ((text.match(STATUS) || [])[2] || 'todo').toLowerCase();
    return { id, file: relative(root, join(dir, f)), title, deps, mdStatus: status };
  });
}

// Writes "Status: <text>" (and a Verified: line) into the ticket file, replacing old ones.
function writeStatus(root, t, status, verified) {
  const file = join(root, t.file);
  let text = readFileSync(file, 'utf8');
  if (STATUS.test(text)) text = text.replace(STATUS, `Status: ${status}`);
  else if (/^#\s.*$/m.test(text)) text = text.replace(/^(#\s.*)$/m, `$1\n\nStatus: ${status}`);
  else text = `Status: ${status}\n\n${text}`;
  if (verified || status !== 'done') text = text.replace(/^Verified:.*\n?/gm, '');
  if (verified) text = text.replace(/^(Status:.*)$/m, `$1\nVerified: ${verified}`);
  writeFileSync(file, text);
}

const sessionCost = (root, session) => { const u = readJson(join(root, USAGE), {}); return u.session === session && typeof u.costUsd === 'number' ? { usd: u.costUsd, ms: u.durationMs } : null; };

export async function main(argv) {
  const [cmd, ...rest] = argv;
  const a = parseArgs(rest, { values: ['--batch', '--check', '--why', '--verified', '--commit', '--type', '--tiers', '--verify', '--tags', '--doubt', '--mutation'] });
  const root = '.';
  const say = (msg, code = 0) => { console.log(`run: ${msg}`); exit(code); };
  const cfg = () => settings('run').value;
  const session = process.env.CLAUDE_CODE_SESSION_ID || null;

  if (cmd === 'start') {
    const folder = String(a._[0] || '').replace(/\/+$/, '');
    if (!folder || !existsSync(join(folder, 'issues'))) say(`usage: run start <folder> (a folder with issues/NN-*.md; got "${folder}")`, 2);
    const old = a.has('--fresh') ? null : readJson(join(folder, 'run.json'), null);
    const finished = old && !old.tickets.some(t => OPEN.has(t.status));
    // A new run proves the tree is green first; a resume skips it (the ticket in flight is red on purpose).
    const smoke = old && !finished ? { status: 0 } : spawnSync(process.execPath, [join(KIT_HOME, 'kit.mjs'), 'check', '--fast'], { encoding: 'utf8', timeout: 30 * 60000 });
    if (smoke.status !== 0) {
      const fail = `${smoke.stdout || ''}${smoke.stderr || ''}`.split('\n').filter(l => /FAIL|MISSING|error/i.test(l)).slice(0, 3).join(' · ') || `exit ${smoke.status}`;
      problem(root, folder, `run start refused: smoke check (check --fast) is red: ${fail}`);
      writeJson(ACTIVE, {}); // no run is active now: later run commands must not act on an older folder
      say(`refused: the smoke check (check --fast) is red before any ticket, so nothing would be proven. ${fail}. Fix it or tell Kim (problems.md).`, 1);
    }
    const head = (git(['rev-parse', 'HEAD']) || '').trim() || null;
    const tickets = parseTickets(root, folder).map(t => {
      const prev = old && old.tickets.find(x => x.id === t.id);
      if (prev && !(finished && prev.status === 'blocked')) return { ...prev, title: t.title, deps: t.deps, file: t.file };
      return { id: t.id, file: t.file, title: t.title, deps: t.deps, status: t.mdStatus === 'done' ? 'done' : 'todo', rounds: 0 };
    });
    if (!tickets.length) { writeJson(ACTIVE, {}); say(`refused: no tickets in ${folder}/issues/`, 1); }
    const run = { folder, session, startCommit: (old && old.startCommit) || head, mode: cfg().swarm && !(old && !finished && old.rateLimited) ? 'swarm' : 'normal', rateLimited: !!(old && !finished && old.rateLimited),
      startedAt: (old && old.startedAt) || Date.now(), current: (old && old.current) || null, tickets, finishDone: old && !finished ? old.finishDone || [] : [] };
    writeJson(join(folder, 'run.json'), run);
    writeJson(ACTIVE, { folder });
    say(`${old ? 'resumed' : 'started'} ${folder}: ${tickets.length} tickets, ${tickets.filter(t => t.status === 'done').length} done, mode ${run.mode}, start commit ${String(run.startCommit).slice(0, 7)}. Next: node .claude/kit/kit.mjs run next`);
  }

  const folder = readJson(ACTIVE, {}).folder;
  const run = folder ? readJson(join(folder, 'run.json'), null) : null;
  if (!run) say('no run here: start one with node .claude/kit/kit.mjs run start <folder>', 2);
  const save = () => { run.updatedAt = Date.now(); writeJson(join(folder, 'run.json'), run); };
  const ticket = (want = OPEN) => {
    const id = String(a._[0] || ''), t = run.tickets.find(x => x.id === id || x.id === pad(id));
    if (!t) say(`no ticket "${id}" in ${folder} (tickets: ${run.tickets.map(x => x.id).join(' ')})`, 2);
    if (!want.has(t.status)) say(`ticket ${t.id} is ${t.status}; ${cmd} needs ${[...want].join(' or ')}`, 1);
    return t;
  };
  const commitOf = id => {
    const log = git(['log', '--format=%H %s', run.startCommit ? `${run.startCommit}..HEAD` : 'HEAD']) || '';
    const line = log.split('\n').find(l => new RegExp(`^\\S+ ${id}:`).test(l));
    return line ? line.split(' ')[0] : null;
  };
  const mine = t => run.current && run.current.id === t.id;
  const release = t => { if (mine(t)) run.current = null; };
  // Checkpoints the ticket's work (refs/kit/wip/<NN>), saves run.json and ends with msg.
  const checkpointed = (t, msg) => {
    const c = checkpoint(t.id);
    run.current = { id: t.id, phase: t.status, checkpoint: c.sha ? c.ref : (mine(t) ? run.current.checkpoint : null) };
    save();
    say(`${msg}${c.sha ? ` · checkpoint ${c.ref}` : ''}`);
  };
  const finish = t => { // the ticket's commit landed: record time and cost, drop its checkpoint
    const now = Date.now();
    if (!t.cost && t.startCost) { const c = sessionCost(root, run.session); if (c) t.cost = { usd: +(c.usd - t.startCost.usd).toFixed(4), tokens: null, minutes: null }; }
    t.minutes = t.minutes ?? (t.startedAt ? Math.round((now - t.startedAt) / 60000) : null);
    spawnSync('git', ['update-ref', '-d', `refs/kit/wip/${t.id}`], { stdio: 'ignore' });
    release(t);
  };

  if (cmd === 'next') {
    let found = 0;
    for (const t of run.tickets) if (t.status === 'done' && !t.commit) { const c = commitOf(t.id); if (c) { t.commit = c; finish(t); found++; } }
    if (found) save();
    const c = cfg(), n = nextOf(run, { usage: readJson(USAGE, {}), budget: c.budget, batch: Math.min(Number(a.values['--batch']) || 1, c.maxAgents) });
    console.log(n.text);
    return 0;
  }

  if (cmd === 'red') {
    const t = ticket();
    if (a.values['--check']) {
      const f = a.values['--check'];
      const h = (git(['hash-object', '-w', '--', f]) || '').trim();
      if (!h) say(`cannot read the check file ${f}`, 2);
      Object.assign(t, { checkFile: f, checkHash: h });
    }
    t.status = 'red';
    t.startedAt ||= Date.now();
    t.startCost ||= sessionCost(root, run.session);
    checkpointed(t, `${t.id} red${t.checkHash ? ` (check ${t.checkFile} locked at ${t.checkHash.slice(0, 7)})` : ''}`);
  }

  if (cmd === 'green') {
    const t = ticket(new Set(['red', 'green']));
    if (t.checkHash) {
      const now = (git(['hash-object', '--', t.checkFile]) || '').trim();
      if (now !== t.checkHash) say(`refused: ${t.checkFile} changed since red (locked ${t.checkHash.slice(0, 7)}, now ${now.slice(0, 7) || 'missing'}). A check is never edited to pass: run resume to restore it, then fix the code.`, 1);
    }
    t.status = 'green';
    checkpointed(t, `${t.id} green`);
  }

  if (cmd === 'fail') { // also a done ticket whose commit failed (a git hook): a fix round like any other
    const t = ticket(new Set([...OPEN, 'done'])), why = a.values['--why'] || '';
    if (t.commit) say(`ticket ${t.id} is committed (${t.commit.slice(0, 7)}); a new problem is a new ticket`, 1);
    if (t.status === 'done') writeStatus(root, t, `red (fix round: ${why || 'the commit failed'})`);
    if (a.has('--rate-limit')) {
      Object.assign(run, { mode: 'normal', rateLimited: true }); // kept on resume
      checkpointed(t, `${t.id} back to build: a usage limit stopped its worker (no round counted). The run is in normal mode now, one ticket at a time`);
    }
    const cap = cfg().loops.fixRounds;
    t.rounds = (t.rounds || 0) + 1;
    if (t.rounds > cap) {
      t.status = 'blocked';
      t.why = `${cap} fix rounds failed${why ? `: ${why}` : ''}`;
      writeStatus(root, t, `blocked (${t.why})`);
      checkpoint(t.id); // the last attempt too, before its files go back
      release(t);
      save();
      say(`${t.id} BLOCKED after ${cap} fix rounds (its work is kept in refs/kit/wip/${t.id}). Put its files back (git checkout -- <changed files>; node .claude/kit/kit.mjs trash <new files>), then: run next`);
    }
    t.status = 'red';
    checkpointed(t, `${t.id} fix round ${t.rounds} of ${cap}${why ? ` (${why})` : ''}`);
  }

  if (cmd === 'done') {
    const t = ticket(new Set(['green', 'done']));
    const sha = a.values['--commit'];
    if (sha && t.status === 'green') say(`refused: run done ${t.id} first (it writes Status: done into the ticket), commit the ticket file with the code, then done ${t.id} --commit <sha>`, 1);
    if (t.status === 'green') { writeStatus(root, t, 'done', a.values['--verified']); t.status = 'done'; t.doneAt = Date.now(); }
    else if (a.values['--verified']) writeStatus(root, t, 'done', a.values['--verified']);
    if (sha) {
      const subject = (git(['log', '-1', '--format=%s', sha]) || '').trim();
      if (!new RegExp(`^${t.id}:`).test(subject)) say(`refused: ${sha} is not a commit "${t.id}: …" (${subject || 'not found'})`, 1);
      t.commit = (git(['rev-parse', sha]) || sha).trim();
      finish(t);
    } else run.current = { id: t.id, phase: 'done', checkpoint: run.current && run.current.checkpoint };
    save();
    say(sha ? `${t.id} done (${t.commit.slice(0, 7)})` : `${t.id} done in its ticket file: commit it now as "${t.id}: ${t.title}" (next records the commit)`);
  }

  if (cmd === 'blocked') {
    const t = ticket(), why = a.values['--why'];
    if (!why) say('usage: run blocked <NN> --why "<reason>"', 2);
    Object.assign(t, { status: 'blocked', why });
    writeStatus(root, t, `blocked (${why})`);
    release(t);
    save();
    say(`${t.id} blocked: ${why}`);
  }

  if (cmd === 'finish') {
    const step = String(a._[0] || ''), budget = cfg().budget;
    if (!FINISH.includes(step)) say(`usage: run finish <${FINISH.join('|')}> (done or skipped)`, 2);
    if (nextOf(run, { budget }).kind === 'TICKET') say('refused: a ticket is still open (run next names it); the finish comes after the tickets', 1);
    if (step === 'save' && !existsSync(join(folder, 'report.md'))) say(`refused: ${folder}/report.md is missing: write the Final report there first (finish.md step 7)`, 1);
    run.finishDone = [...new Set([...(run.finishDone || []), step])];
    save();
    say(`finish ${step} recorded. Next: ${nextOf(run, { budget }).text.split('\n')[0]}`);
  }

  if (cmd === 'stop') {
    writeJson(ACTIVE, {});
    problem(root, folder, `run stopped by Kim (run stop)${run.current ? ` during ticket ${run.current.id}` : ''}`);
    say(`stopped ${folder}: the Stop hook lets go. Its tickets and checkpoints stay; /deliver ${folder} picks it up again.`);
  }

  if (cmd === 'cost') {
    const t = ticket(new Set(['todo', 'red', 'green', 'done', 'blocked']));
    const [usd, tokens, minutes] = a._.slice(1).map(Number);
    if (![usd, tokens, minutes].every(Number.isFinite)) say('usage: run cost <NN> <usd> <tokens> <minutes>', 2);
    Object.assign(t, { cost: { usd, tokens, minutes }, minutes });
    save();
    say(`${t.id} cost $${usd} · ${tokens} tokens · ${minutes} min`);
  }

  if (cmd === 'log') {
    const t = ticket(new Set(['done', 'blocked']));
    const v = k => a.values[`--${k}`];
    const [s, e] = String(v('tiers') || '?').split(/>|→/).map(x => x.trim());
    const c = t.cost || {}, mins = c.minutes ?? t.minutes;
    const cost = [c.usd != null ? `$${c.usd}` : null, c.tokens ? `${c.tokens} tokens` : null, mins != null ? `${mins} min` : null].filter(Boolean).join(' ') || 'unknown';
    const line = [new Date().toISOString().slice(0, 10), basename(folder), t.id, v('type') || 'normal', `start tier ${s} → end tier ${e || s}`,
      `rounds ${t.rounds || 0}`, `verify ${v('verify') || (t.status === 'done' ? 'pass' : 'none')}`, t.status, `tags ${v('tags') || '-'}`,
      `swarm ${run.mode === 'swarm' ? 'yes' : 'no'}`, `doubt ${v('doubt') || 'skip'}`, `mutation ${v('mutation') || 'skip'}`, `cost ${cost}`].join(' | ');
    mkdirSync('.claude/memory', { recursive: true });
    appendFileSync('.claude/memory/runs.log', `${line}\n`);
    say(`logged: ${line}`);
  }

  if (cmd === 'resume') { // every ticket in flight (swarm has several): its locked check back; the tree checkpointed once
    const live = run.tickets.filter(x => x.status === 'red' || x.status === 'green' || (x.status === 'done' && !x.commit));
    const t = live.find(x => run.current && x.id === run.current.id) || live[0];
    if (!t) say(`nothing in flight. Next: node .claude/kit/kit.mjs run next`);
    const cur = run.current = run.current && run.current.id === t.id ? run.current : { id: t.id, phase: t.status, checkpoint: null };
    const dirty = (git(['status', '--porcelain', '--untracked-files=all']) || '').split('\n').filter(l => l && !/ (\.scratch|\.trash|\.claude\/(state|memory))\//.test(l)).length;
    const cp = dirty ? checkpoint(t.id) : { sha: null };
    if (cp.sha) cur.checkpoint = cp.ref;
    const restore = x => {
      if (!x.checkHash || (git(['hash-object', '--', x.checkFile]) || '').trim() === x.checkHash) return false;
      writeFileSync(x.checkFile, git(['cat-file', 'blob', x.checkHash]) || '');
      return true;
    };
    let restored = restore(t) ? ` Restored ${t.checkFile} to its locked version.` : '';
    const others = live.filter(x => x !== t).map(x => `${x.id} ${x.title} (${x.status}${restore(x) ? `, ${x.checkFile} restored` : ''})`);
    if (others.length) restored += ` Also in flight: ${others.join('; ')}.`;
    save();
    const step = { red: 'build it until its check passes, then run green', green: 'finish the ticket gate, then run done', done: `commit it as "${t.id}: ${t.title}"`, todo: 'write its check, then run red' }[t.status];
    say(`RESUME ${t.id} ${t.title}: ${t.status}, ${dirty} changed file(s) on disk${cur.checkpoint ? `, checkpoint ${cur.checkpoint}` : ''}.${restored} Continue from the files on disk: ${step}.`);
  }

  if (cmd === 'status') {
    console.log(`run: ${folder} · start commit ${run.startCommit} · mode ${run.mode} · session ${run.session || 'none'} · finish: ${(run.finishDone || []).join(' ') || 'none yet'}`);
    for (const t of run.tickets) console.log(`${t.id} ${t.status.padEnd(7)} ${t.title}${t.commit ? ` (${t.commit.slice(0, 7)})` : ''}${t.why ? ` - ${t.why}` : ''}`);
    return 0;
  }

  say('usage: node .claude/kit/kit.mjs run start|next|red|green|fail|done|blocked|finish|resume|stop|cost|log|status ... (run --help)', 2);
}
