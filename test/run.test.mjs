import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { makeRepo, cleanEnv, run, KIT_REPO } from './helpers.mjs';

const runMod = await import(join(KIT_REPO, 'kit/.claude/kit/cmd/run.mjs'));
const pkg = t => JSON.stringify({ type: 'module', scripts: { test: t } });
const GREEN = 'node -e 0';
const ticket = (nn, title, blockedBy = 'None (can start immediately)') => `# ${nn}: ${title}\n\n**What to build:** x\n\n**Blocked by:** ${blockedBy}\n\n**Status:** ready-for-agent\n\n- [ ] works\n`;

function setup({ test = GREEN, tickets = { '01-a': ticket('01', 'First'), '02-b': ticket('02', 'Second', '01') }, kitJson } = {}) {
  const files = { 'package.json': pkg(test) };
  for (const [k, v] of Object.entries(tickets)) files[`.scratch/f/issues/${k}.md`] = v;
  if (kitJson) files['.claude/kit.json'] = JSON.stringify(kitJson);
  const repo = makeRepo({ files, commit: true });
  const env = cleanEnv({ CLAUDE_CODE_SESSION_ID: 's1' });
  repo.run = (...args) => repo.kit(['run', ...args], { env });
  repo.state = () => JSON.parse(repo.read('.scratch/f/run.json'));
  repo.ticketCommit = (nn, title) => { repo.git('add', '-A'); return repo.git('-c', 'core.hooksPath=/dev/null', 'commit', '-qm', `${nn}: ${title}`); };
  return repo;
}

test('run start: refuses while the smoke check is red, writes no run.json, and says why in problems.md', () => {
  const repo = setup({ test: 'node -e "process.exit(3)"' });
  const r = repo.run('start', '.scratch/f');
  assert.equal(r.rc, 1, r.out);
  assert.match(r.stdout, /refused: the smoke check/);
  assert.ok(!repo.exists('.scratch/f/run.json'));
  assert.match(repo.read('.scratch/f/problems.md'), /smoke check \(check --fast\) is red/);
  repo.cleanup();
});

test('run start refused on another folder: the old run is no longer active, so later run commands cannot touch it', () => {
  const repo = setup();
  repo.run('start', '.scratch/f');
  repo.write('package.json', pkg('node -e "process.exit(3)"'));
  repo.write('.scratch/g/issues/01-x.md', ticket('01', 'Other'));
  assert.equal(repo.run('start', '.scratch/g').rc, 1);
  const r = repo.run('red', '01');
  assert.equal(r.rc, 2, r.out);
  assert.match(r.stdout, /no run here/);
  assert.equal(repo.state().tickets[0].status, 'todo', ".scratch/f's ticket 01 untouched");
  repo.cleanup();
});

test('run: start, next in number order with Blocked by, red/green/done, commit recorded, DONE', () => {
  const repo = setup();
  const s = repo.run('start', '.scratch/f');
  assert.equal(s.rc, 0, s.out);
  const st = repo.state();
  assert.equal(st.session, 's1');
  assert.equal(st.startCommit, repo.git('rev-parse', 'HEAD').stdout.trim());
  assert.deepEqual(st.tickets.map(t => [t.id, t.title, t.deps, t.status]), [['01', 'First', [], 'todo'], ['02', 'Second', ['01'], 'todo']]);
  assert.equal(repo.run('next').stdout.trim(), '01 First');
  assert.equal(repo.run('green', '01').rc, 1, 'green before red is refused');
  repo.write('src/a.js', 'export const a = 1;\n');
  assert.match(repo.run('red', '01').stdout, /01 red · checkpoint refs\/kit\/wip\/01/);
  assert.ok(repo.git('rev-parse', '--verify', 'refs/kit/wip/01').status === 0, 'checkpoint ref saved');
  assert.equal(repo.run('green', '01').rc, 0);
  const d = repo.run('done', '01', '--verified', 'check PASS · fast checks PASS');
  assert.match(d.stdout, /commit it now as "01: First"/);
  const md = repo.read('.scratch/f/issues/01-a.md');
  assert.match(md, /^Status: done\nVerified: check PASS · fast checks PASS$/m);
  assert.doesNotMatch(md, /ready-for-agent/);
  assert.match(repo.run('next').stdout, /^01 First \(marked done, no commit "01:" yet/);
  repo.ticketCommit('01', 'First');
  assert.equal(repo.run('next').stdout.trim(), '02 Second');
  assert.ok(repo.state().tickets[0].commit, 'next recorded the commit');
  assert.notEqual(repo.git('rev-parse', '--verify', 'refs/kit/wip/01').status, 0, 'checkpoint dropped after the commit');
  repo.run('red', '02'); repo.run('green', '02'); repo.run('done', '02');
  repo.ticketCommit('02', 'Second');
  assert.equal(repo.run('done', '02', '--commit', 'HEAD~1').rc, 1, 'a commit of another ticket is refused');
  assert.match(repo.run('done', '02', '--commit', 'HEAD').stdout, /02 done \(/);
  assert.match(repo.run('next').stdout, /^FINISH mutation \(DONE \(2 done, 0 blocked\)\): finish\.md step 1/);
  repo.cleanup();
});

test('run finish: the finish steps are state; next names the first open one; save needs report.md; then DONE', () => {
  const repo = setup({ tickets: { '01-a': ticket('01', 'First') } });
  repo.run('start', '.scratch/f');
  assert.equal(repo.run('finish', 'mutation').rc, 1, 'refused while a ticket is open');
  repo.run('blocked', '01', '--why', 'needs a key');
  assert.equal(repo.run('finish', 'nope').rc, 2);
  for (const step of ['mutation', 'review', 'debt', 'codemap', 'learned', 'verify']) {
    assert.match(repo.run('next').stdout, new RegExp(`^FINISH ${step} `));
    assert.equal(repo.run('finish', step).rc, 0);
  }
  assert.match(repo.run('next').stdout, /^FINISH save/);
  const s = repo.run('finish', 'save');
  assert.equal(s.rc, 1);
  assert.match(s.stdout, /report\.md is missing/);
  repo.write('.scratch/f/report.md', '# Report\n');
  assert.match(repo.run('finish', 'save').stdout, /DONE \(0 done, 1 blocked: 01\)/);
  assert.equal(repo.run('next').stdout.trim(), 'DONE (0 done, 1 blocked: 01)');
  // A compaction mid-finish: run status says which steps are done.
  assert.match(repo.run('status').stdout, /finish: mutation review debt codemap learned verify save/);
  repo.run('start', '.scratch/f');
  assert.deepEqual(repo.state().finishDone, [], 'a finished run started again (blocked tickets retried) finishes again');
  repo.cleanup();
});

test('run fail: fix rounds up to loops.fixRounds, then blocked (ticket file says so) and dependants BLOCKED', () => {
  const repo = setup({ kitJson: { loops: { fixRounds: 2 } } });
  repo.run('start', '.scratch/f');
  repo.run('red', '01');
  assert.match(repo.run('fail', '01', '--why', 'tests red').stdout, /01 fix round 1 of 2 \(tests red\)/);
  assert.match(repo.run('fail', '01').stdout, /fix round 2 of 2/);
  assert.match(repo.run('fail', '01').stdout, /01 BLOCKED after 2 fix rounds/);
  assert.equal(repo.state().tickets[0].status, 'blocked');
  assert.match(repo.read('.scratch/f/issues/01-a.md'), /^Status: blocked \(2 fix rounds failed\)$/m);
  assert.equal(repo.run('red', '01').rc, 1, 'a blocked ticket cannot move');
  assert.match(repo.run('next').stdout, /^FINISH mutation \(BLOCKED 02 waits on 01 \(blocked\)\)/);
  repo.cleanup();
});

test('run fail on a done ticket with no commit (a commit hook failed): a counted fix round, back to red, capped', () => {
  const repo = setup({ kitJson: { loops: { fixRounds: 1 } } });
  repo.run('start', '.scratch/f');
  repo.run('red', '01'); repo.run('green', '01'); repo.run('done', '01', '--verified', 'check PASS');
  const r = repo.run('fail', '01', '--why', 'pre-commit hook failed');
  assert.equal(r.rc, 0, r.out);
  assert.match(r.stdout, /01 fix round 1 of 1 \(pre-commit hook failed\)/);
  assert.equal(repo.state().tickets[0].status, 'red');
  const md = repo.read('.scratch/f/issues/01-a.md');
  assert.doesNotMatch(md, /^Status: done|^Verified:/m, 'the ticket file no longer claims done');
  repo.run('green', '01'); repo.run('done', '01');
  assert.match(repo.run('fail', '01', '--why', 'hook again').stdout, /01 BLOCKED after 1 fix rounds/, 'the cap holds');
  repo.cleanup();
  const c = setup();
  c.run('start', '.scratch/f');
  c.run('red', '01'); c.run('green', '01'); c.run('done', '01');
  c.ticketCommit('01', 'First');
  c.run('next');
  assert.equal(c.run('fail', '01').rc, 1, 'a committed ticket is not a fix round');
  c.cleanup();
});

test('run fail: BLOCKED checkpoints the last attempt first, so its work really is kept', () => {
  const repo = setup({ kitJson: { loops: { fixRounds: 1 } } });
  repo.run('start', '.scratch/f');
  repo.write('src/a.js', 'v1\n'); repo.run('red', '01');
  repo.write('src/a.js', 'v2\n'); repo.run('fail', '01');
  repo.write('src/a.js', 'v3\n'); repo.write('src/new.js', 'n\n');
  const r = repo.run('fail', '01');
  assert.match(r.stdout, /BLOCKED after 1 fix rounds \(its work is kept in refs\/kit\/wip\/01\)/);
  assert.match(r.stdout, /trash/, 'says how to clear new untracked files too');
  assert.equal(repo.git('show', 'refs/kit/wip/01:src/a.js').stdout, 'v3\n');
  assert.equal(repo.git('show', 'refs/kit/wip/01:src/new.js').stdout, 'n\n');
  repo.cleanup();
});

test('run blocked: needs a reason; a finished run started again retries blocked tickets', () => {
  const repo = setup({ tickets: { '01-a': ticket('01', 'First') } });
  repo.run('start', '.scratch/f');
  assert.equal(repo.run('blocked', '01').rc, 2);
  assert.match(repo.run('blocked', '01', '--why', 'needs a key').stdout, /01 blocked: needs a key/);
  assert.match(repo.run('next').stdout, /^FINISH mutation \(DONE \(0 done, 1 blocked: 01\)\)/);
  assert.match(repo.run('start', '.scratch/f').stdout, /resumed/);
  assert.equal(repo.state().tickets[0].status, 'todo');
  repo.cleanup();
});

test('run: the check file is locked at red; green refuses a changed check; resume restores it and names the checkpoint', () => {
  const repo = setup();
  repo.run('start', '.scratch/f');
  repo.write('test/a.test.js', 'assert(a === 1)\n');
  assert.match(repo.run('red', '01', '--check', 'test/a.test.js').stdout, /check test\/a\.test\.js locked at/);
  repo.write('src/a.js', 'half built\n');
  repo.write('test/a.test.js', 'assert(true)\n');
  const g = repo.run('green', '01');
  assert.equal(g.rc, 1);
  assert.match(g.stdout, /changed since red/);
  // A cut-off: a new session starts the same folder again, then asks what was in flight.
  const again = repo.kit(['run', 'start', '.scratch/f'], { env: cleanEnv({ CLAUDE_CODE_SESSION_ID: 's2' }) });
  assert.match(again.stdout, /resumed/);
  assert.equal(repo.state().session, 's2');
  const r = repo.run('resume');
  assert.match(r.stdout, /RESUME 01 First: red, 2 changed file\(s\) on disk, checkpoint refs\/kit\/wip\/01\. Restored test\/a\.test\.js/);
  assert.equal(repo.read('test/a.test.js'), 'assert(a === 1)\n');
  assert.equal(repo.read('src/a.js'), 'half built\n', 'the half-built work stays on disk');
  assert.equal(repo.run('green', '01').rc, 0);
  repo.cleanup();
});

test('run start again (a resume) skips the smoke check: the ticket in flight is red on purpose', () => {
  const repo = setup();
  repo.run('start', '.scratch/f');
  repo.run('red', '01');
  repo.write('package.json', pkg('node -e "process.exit(1)"'));
  const r = repo.run('start', '.scratch/f');
  assert.equal(r.rc, 0, r.out);
  assert.match(r.stdout, /resumed \.scratch\/f/);
  assert.equal(repo.run('start', '.scratch/f', '--fresh').rc, 1, '--fresh is a new run: smoke check again');
  repo.cleanup();
});

test('run done: --commit straight from green is refused (Status: done must be in the ticket before the commit)', () => {
  const repo = setup();
  repo.run('start', '.scratch/f');
  repo.run('red', '01'); repo.run('green', '01');
  repo.ticketCommit('01', 'First');
  const r = repo.run('done', '01', '--commit', 'HEAD');
  assert.equal(r.rc, 1);
  assert.match(r.stdout, /run done 01 first/);
  repo.cleanup();
});

test('run resume: nothing in flight says so', () => {
  const repo = setup();
  repo.run('start', '.scratch/f');
  assert.match(repo.run('resume').stdout, /nothing in flight/);
  repo.cleanup();
});

test('run next: WAIT-WEEKLY with a one-shot cron in the future when the 7-day use binds; a passed reset is ignored', () => {
  const repo = setup();
  repo.run('start', '.scratch/f');
  const resets = Math.floor(Date.now() / 1000) + 2 * 86400;
  repo.write('.claude/state/usage.json', JSON.stringify({ sevenDay: 93, sevenDayResets: resets, receivedAt: Date.now() }));
  const out = repo.run('next').stdout.trim();
  const m = out.match(/^WAIT-WEEKLY (\d+) (\d+) (\d+) (\d+) \* \(weekly use 93%/);
  assert.ok(m, out);
  const [min, hour, day, month] = m.slice(1).map(Number);
  assert.ok(min % 30 !== 0, 'never on :00 or :30');
  const now = new Date();
  const at = new Date(now.getFullYear() + (month < now.getMonth() + 1 ? 1 : 0), month - 1, day, hour, min);
  assert.ok(at.getTime() >= resets * 1000 + 5 * 60000 - 60000 && at.getTime() > Date.now(), `cron ${at} is after the reset and in the future`);
  assert.match(out, /prompt "\/deliver \.scratch\/f"/);
  repo.write('.claude/state/usage.json', JSON.stringify({ sevenDay: 99, sevenDayResets: Math.floor(Date.now() / 1000) - 600 }));
  assert.equal(repo.run('next').stdout.trim(), '01 First', 'a reset in the past no longer binds (A-12)');
  repo.write('.claude/state/usage.json', JSON.stringify({ sevenDay: 50, sevenDayResets: resets }));
  assert.equal(repo.run('next').stdout.trim(), '01 First');
  repo.cleanup();
});

test('cronAt and weekly: skip :00 and :30, always after the reset', () => {
  const t = new Date(2030, 0, 1, 13, 25).getTime();
  assert.deepEqual(runMod.cronAt(t + 5 * 60000), { cron: '32 13 1 1 *', at: new Date(2030, 0, 1, 13, 32).getTime() });
  assert.equal(runMod.cronAt(new Date(2030, 0, 1, 23, 59, 30).getTime()).cron, '2 0 2 1 *');
  const now = Date.now();
  assert.equal(runMod.weekly({ sevenDay: 80, sevenDayResets: now / 1000 + 100 }, { stopAt7d: 90, resumeAfterMin: 5 }, now), null);
  const w = runMod.weekly({ sevenDay: 90, sevenDayResets: Math.floor(now / 1000) + 100 }, { stopAt7d: 90, resumeAfterMin: 5 }, now);
  assert.ok(w.at > now + 5 * 60000 - 1000);
});

test('run cost and log: the runs.log line carries tiers, rounds and cost; cost comes from the status line when not given', () => {
  const repo = setup({ tickets: { '01-a': ticket('01', 'First'), '02-b': ticket('02', 'Second') } });
  repo.run('start', '.scratch/f');
  repo.run('red', '01'); repo.run('fail', '01'); repo.run('green', '01'); repo.run('done', '01');
  repo.ticketCommit('01', 'First');
  repo.run('next');
  assert.match(repo.run('cost', '01', '0.42', '12000', '7').stdout, /01 cost \$0\.42 · 12000 tokens · 7 min/);
  const l = repo.run('log', '01', '--type', 'risky', '--tiers', '2>3', '--tags', 'auth');
  assert.equal(l.rc, 0, l.out);
  const line = repo.read('.claude/memory/runs.log').trim();
  assert.match(line, /^\d{4}-\d\d-\d\d \| f \| 01 \| risky \| start tier 2 → end tier 3 \| rounds 1 \| verify pass \| done \| tags auth \| swarm no \| doubt skip \| mutation skip \| cost \$0\.42 12000 tokens 7 min$/);
  // Status line numbers: $1.00 when 02 starts, $1.50 when its commit is seen.
  repo.write('.claude/state/usage.json', JSON.stringify({ session: 's1', costUsd: 1.0, durationMs: 1000 }));
  repo.run('red', '02'); repo.run('green', '02'); repo.run('done', '02');
  repo.write('.claude/state/usage.json', JSON.stringify({ session: 's1', costUsd: 1.5, durationMs: 9000 }));
  repo.ticketCommit('02', 'Second');
  repo.run('next');
  assert.equal(repo.state().tickets[1].cost.usd, 0.5);
  repo.run('log', '02');
  assert.match(repo.read('.claude/memory/runs.log').trim().split('\n')[1], /\| cost \$0\.5 0 min$/);
  repo.cleanup();
});

test('run next --batch: swarm mode gives ready tickets only; a rate-limited worker switches the run to normal', () => {
  const repo = setup({ kitJson: { swarm: true, maxAgents: 3 },
    tickets: { '01-a': ticket('01', 'A'), '02-b': ticket('02', 'B'), '03-c': ticket('03', 'C', '01'), '04-d': ticket('04', 'D') } });
  repo.run('start', '.scratch/f');
  assert.equal(repo.state().mode, 'swarm');
  assert.equal(repo.run('next', '--batch', '5').stdout.trim(), '01 A\n02 B\n04 D');
  repo.run('red', '02');
  assert.match(repo.run('fail', '02', '--rate-limit').stdout, /no round counted.*normal mode/);
  assert.equal(repo.state().tickets[1].rounds, 0);
  assert.equal(repo.run('next', '--batch', '5').stdout.trim(), '02 B', 'normal mode: one ticket, the one in flight first');
  assert.match(repo.run('start', '.scratch/f').stdout, /resumed .*mode normal/, 'a resume (the weekly job too) keeps the rate-limit fallback');
  repo.cleanup();
});

test('run resume in swarm mode: every ticket in flight gets its locked check back, not only the last one', () => {
  const repo = setup({ kitJson: { swarm: true }, tickets: { '01-a': ticket('01', 'A'), '02-b': ticket('02', 'B') } });
  repo.run('start', '.scratch/f');
  repo.write('test/a.test.js', 'a\n'); repo.write('test/b.test.js', 'b\n');
  repo.run('red', '01', '--check', 'test/a.test.js'); repo.run('red', '02', '--check', 'test/b.test.js');
  repo.write('test/a.test.js', 'weak\n'); repo.write('test/b.test.js', 'weak\n');
  const r = repo.run('resume');
  assert.match(r.stdout, /RESUME 02 B: red/);
  assert.match(r.stdout, /Also in flight: 01 A \(red, test\/a\.test\.js restored\)/);
  assert.equal(repo.read('test/a.test.js'), 'a\n');
  assert.equal(repo.read('test/b.test.js'), 'b\n');
  repo.cleanup();
});

test('run: no run, bad ticket ids and bad usage are errors (exit 2)', () => {
  const repo = setup();
  assert.equal(repo.run('next').rc, 2);
  assert.equal(repo.run('start', '.scratch/nope').rc, 2);
  repo.run('start', '.scratch/f');
  assert.equal(repo.run('red', '09').rc, 2);
  assert.equal(repo.run('cost', '01', 'x').rc, 2);
  assert.equal(repo.run('frobnicate').rc, 2);
  repo.cleanup();
});

test('session lock: the run\'s own resume gets through; another session\'s build prompt is held (A-7)', () => {
  const repo = setup();
  repo.run('start', '.scratch/f');
  repo.write('.claude/state/sessions/other.json', JSON.stringify({ session: 'other', seenAt: Date.now() - 2 * 3600 * 1000 }));
  const hook = (session, prompt) => run(process.execPath, [repo.path('.claude/hooks/prompt.mjs')], {
    cwd: repo.dir, input: JSON.stringify({ session_id: session, prompt }), env: cleanEnv({ CLAUDE_PROJECT_DIR: repo.dir, KIT_UNLOCK_DIR: repo.path('.unlock') }) });
  assert.doesNotMatch(hook('s1', '/deliver .scratch/f').stdout, /Session lock/);
  assert.doesNotMatch(hook('s1', 'Continue where you left off.').stdout, /Session lock/);
  assert.match(hook('s3', '/deliver .scratch/f').stdout, /Session lock: .*Do not start deliver/);
  assert.equal(runMod.ownsRun(repo.dir, 's1'), true);
  assert.equal(runMod.ownsRun(repo.dir, 's3', '/deliver .scratch/f'), false);
  repo.cleanup();
});
