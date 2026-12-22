import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRepo, cleanEnv, run, tempDir } from './helpers.mjs';

const ticket = (nn, title) => `# ${nn}: ${title}\n\n**Blocked by:** None\n\n**Status:** ready-for-agent\n`;

function setup({ start = true } = {}) {
  const repo = makeRepo({ files: { 'package.json': JSON.stringify({ type: 'module', scripts: { test: 'node -e 0' } }),
    '.scratch/f/issues/01-a.md': ticket('01', 'First'), '.scratch/f/issues/02-b.md': ticket('02', 'Second') }, commit: true });
  repo.run = (...args) => repo.kit(['run', ...args], { env: cleanEnv({ CLAUDE_CODE_SESSION_ID: 's1' }) });
  repo.hook = input => run(process.execPath, [repo.path('.claude/hooks/stop.mjs')], {
    cwd: repo.dir, input: JSON.stringify({ hook_event_name: 'Stop', stop_hook_active: false, ...input }), env: cleanEnv({ CLAUDE_PROJECT_DIR: repo.dir }) });
  repo.prompt = (text, sid = 's1') => run(process.execPath, [repo.path('.claude/hooks/prompt.mjs')], {
    cwd: repo.dir, input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: sid, prompt: text }), env: cleanEnv({ CLAUDE_PROJECT_DIR: repo.dir, KIT_UNLOCK_DIR: tempDir('stop-unlock-') }) });
  if (start) assert.equal(repo.run('start', '.scratch/f').rc, 0);
  return repo;
}

test('stop hook: silent with no run, and for a session that does not own the run', () => {
  const none = setup({ start: false });
  const r = none.hook({ session_id: 's1' });
  assert.equal(r.rc, 0);
  assert.equal(r.stdout, '');
  none.cleanup();
  const repo = setup();
  const other = repo.hook({ session_id: 's2' });
  assert.equal(other.rc, 0);
  assert.equal(other.stdout, '');
  repo.cleanup();
});

test('stop hook: blocks with the next ticket while this session\'s run has one', () => {
  const repo = setup();
  const r = repo.hook({ session_id: 's1' });
  assert.equal(r.rc, 0);
  assert.deepEqual(JSON.parse(r.stdout), { decision: 'block', reason: 'Ticket 01 (First) is next. Continue /deliver .scratch/f: node .claude/kit/kit.mjs run next.' });
  repo.cleanup();
});

test('stop hook: silent while a subagent or shell command still runs in the background (its report wakes the session)', () => {
  const repo = setup();
  for (const task of [{ type: 'subagent', status: 'running', agent_type: 'worker' }, { type: 'shell', status: 'running', command: 'npm test' }]) {
    assert.equal(repo.hook({ session_id: 's1', background_tasks: [{ id: 't1', ...task }] }).stdout, '', task.type);
  }
  assert.equal(repo.exists('.scratch/f/problems.md'), false, 'no false "gave up" line');
  for (const tasks of [[{ id: 'm', type: 'monitor', status: 'running' }], [{ id: 't', type: 'subagent', status: 'completed' }], []])
    assert.match(repo.hook({ session_id: 's1', background_tasks: tasks }).stdout, /"decision":"block"/, JSON.stringify(tasks));
  repo.cleanup();
});

test('stop hook: Kim\'s own message that is not a resume pauses it; continue or /deliver resumes it; run stop ends the run', () => {
  const repo = setup();
  const blocks = () => /"decision":"block"/.test(repo.hook({ session_id: 's1' }).stdout);
  assert.ok(blocks());
  assert.match(repo.prompt('stop, explain what ticket 01 does').stdout, /paused/);
  assert.equal(blocks(), false, 'Kim said stop: the hook leaves his turns alone');
  repo.prompt('<task-notification>worker done</task-notification>');
  assert.equal(blocks(), false, 'a subagent report is not Kim speaking: still paused');
  repo.prompt('and what about the tests?', 's2');
  assert.equal(blocks(), false, 'another session never resumes this one');
  repo.prompt('ok, continue');
  assert.ok(blocks(), '"continue" resumes it');
  repo.prompt('why is 01 so slow?');
  assert.equal(blocks(), false);
  repo.prompt('/deliver .scratch/f');
  assert.ok(blocks(), '/deliver resumes it (the cron prompt too)');
  repo.prompt("don't continue, wait");
  assert.equal(blocks(), false, 'a stop word wins over "continue"');
  repo.run('start', '.scratch/f');
  assert.ok(blocks(), 'run start (the skill resuming) clears the pause');
  const r = repo.run('stop');
  assert.equal(r.rc, 0, r.out);
  assert.match(r.stdout, /stopped/);
  assert.equal(blocks(), false, 'run stop: no run any more');
  assert.match(repo.read('.scratch/f/problems.md'), /run stopped by Kim/);
  repo.cleanup();
});

test('stop hook: a weekly wait with no resume job in session_crons sends Claude back to make it', () => {
  const repo = setup();
  repo.write('.claude/state/usage.json', JSON.stringify({ sevenDay: 95, sevenDayResets: Math.floor(Date.now() / 1000) + 86400 }));
  const r = JSON.parse(repo.hook({ session_id: 's1', session_crons: [{ id: 'c', schedule: '1 2 3 4 *', recurring: true, prompt: 'check the build' }] }).stdout);
  assert.match(r.reason, /^The weekly wait has no resume job: make one one-shot CronCreate at "\d+ \d+ \d+ \d+ \*" with the prompt "\/deliver \.scratch\/f"/);
  for (const prompt of ['/deliver .scratch/f', '/feature continue f'])
    assert.equal(repo.hook({ session_id: 's1', session_crons: [{ id: 'c', schedule: '1 2 3 4 *', recurring: false, prompt }] }).stdout, '', prompt);
  assert.equal(repo.hook({ session_id: 's1' }).stdout, '', 'no session_crons field (registry not reachable): silent');
  repo.cleanup();
});

test('stop hook: gives up after run.stopBlocks continuations with no progress (reading state is not progress), resets on progress', () => {
  const repo = setup();
  repo.write('.claude/kit.json', JSON.stringify({ run: { stopBlocks: 3 } }));
  const blocks = [0, 1, 2, 3, 4].map(i => { repo.run('next'); repo.run('status'); return repo.hook({ session_id: 's1', stop_hook_active: i > 0 }).stdout !== ''; });
  assert.deepEqual(blocks, [true, true, true, false, false]);
  assert.equal((repo.read('.scratch/f/problems.md').match(/stop hook gave up/g) || []).length, 1, 'one problems line, not one per stop');
  assert.match(repo.hook({ session_id: 's1', stop_hook_active: false }).stdout, /"decision":"block"/, 'a fresh stop (not a continuation) starts a new chain');
  for (let i = 0; i < 3; i++) repo.hook({ session_id: 's1', stop_hook_active: true });
  assert.equal(repo.hook({ session_id: 's1', stop_hook_active: true }).stdout, '');
  repo.run('red', '01');
  assert.match(repo.hook({ session_id: 's1', stop_hook_active: true }).stdout, /"decision":"block"/, 'a ticket moved on: blocking again');
  repo.cleanup();
});

test('stop hook: silent when the run is DONE, BLOCKED or waiting for the weekly reset', () => {
  const repo = setup();
  repo.write('.claude/state/usage.json', JSON.stringify({ sevenDay: 95, sevenDayResets: Math.floor(Date.now() / 1000) + 86400 }));
  assert.equal(repo.hook({ session_id: 's1' }).stdout, '', 'WAIT-WEEKLY');
  repo.write('.claude/state/usage.json', '{}');
  repo.run('blocked', '01', '--why', 'x');
  repo.run('blocked', '02', '--why', 'y');
  assert.deepEqual(JSON.parse(repo.hook({ session_id: 's1' }).stdout).reason, 'Finish step mutation is next (.claude/skills/deliver/finish.md). Continue /deliver .scratch/f: node .claude/kit/kit.mjs run next.');
  for (const step of ['mutation', 'review', 'debt', 'codemap', 'learned', 'verify']) repo.run('finish', step);
  assert.match(repo.hook({ session_id: 's1' }).stdout, /Finish step save/, 'the report is not written yet');
  repo.write('.scratch/f/report.md', 'r\n');
  repo.run('finish', 'save');
  assert.equal(repo.hook({ session_id: 's1' }).stdout, '', 'DONE and finished');
  repo.cleanup();
});

test('stop hook: a finished slice of an automated /feature sends Claude on to the next open slice; plan mode, a blocked slice or a stop is silent', () => {
  const repo = makeRepo({ files: { 'package.json': JSON.stringify({ type: 'module', scripts: { test: 'node -e 0' } }),
    '.scratch/x--01-a/issues/01-a.md': ticket('01', 'First') }, commit: true });
  const env = cleanEnv({ CLAUDE_CODE_SESSION_ID: 's1' });
  const kit = (...args) => repo.kit(['run', ...args], { env });
  const hook = () => run(process.execPath, [repo.path('.claude/hooks/stop.mjs')], {
    cwd: repo.dir, input: JSON.stringify({ hook_event_name: 'Stop', session_id: 's1' }), env: cleanEnv({ CLAUDE_PROJECT_DIR: repo.dir }) }).stdout;
  const slices = (mode, s1, s2, extra = '') => repo.write('.scratch/x/slices.md', `# Slices: x\nMap: none · Mode: ${mode} · Until done: no · Undo tag: none\n${extra}| NN | Slice | Folder | Status | Commits |\n|---|---|---|---|---|\n| 01 | a | .scratch/x--01-a/ | ${s1} | |\n| 02 | b | .scratch/x--02-b/ | ${s2} | |\n`);
  slices('auto', 'todo', 'todo');
  kit('start', '.scratch/x--01-a');
  kit('blocked', '01', '--why', 'k');
  repo.write('.scratch/x--01-a/report.md', 'r\n');
  for (const step of ['mutation', 'review', 'debt', 'codemap', 'learned', 'verify', 'save']) kit('finish', step);
  assert.equal(JSON.parse(hook()).reason, 'Slice 01 (todo) in .scratch/x/slices.md is open. Continue /feature continue x.');
  slices('auto', 'done 1a..2b', 'todo');
  assert.match(hook(), /Slice 02 \(todo\)/);
  slices('plan', 'done', 'todo');
  assert.equal(hook(), '', 'plan only: Kim runs the next slice');
  slices('auto', 'blocked: no key', 'todo');
  assert.equal(hook(), '', 'a blocked slice ends the run');
  slices('autogrill', 'done', 'todo', 'Stopped: run cap reached\n');
  assert.equal(hook(), '', 'the run cap stopped it');
  slices('auto', 'done', 'done');
  assert.equal(hook(), '', 'every slice done');
  repo.cleanup();
});

test('stop hook: a broken run.json never traps the session', () => {
  const repo = setup();
  repo.write('.scratch/f/run.json', '{"session":"s1","tickets":');
  const r = repo.hook({ session_id: 's1' });
  assert.equal(r.rc, 0);
  assert.equal(r.stdout, '');
  repo.cleanup();
});

test('StopFailure: a line in the run\'s problems.md, or in .claude/state/problems.md with no run of this session', () => {
  const repo = setup();
  repo.run('red', '01');
  const r = repo.hook({ hook_event_name: 'StopFailure', session_id: 's1', error: 'rate_limit', last_assistant_message: 'API Error: Rate limit reached' });
  assert.equal(r.rc, 0);
  assert.equal(r.stdout, '');
  assert.match(repo.read('.scratch/f/problems.md'), /API error \(rate_limit\) during ticket 01: API Error: Rate limit reached/);
  repo.hook({ hook_event_name: 'StopFailure', session_id: 'zz', error: 'server_error' });
  assert.match(repo.read('.claude/state/problems.md'), /API error \(server_error\)/);
  repo.cleanup();
});
