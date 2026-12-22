// The authorized path (Kim's signed "I authorize") is not run here: the push gate reads the unlock from the real home
// folder on purpose, so a test cannot plant one. test/guard-suite.mjs proves the prompt hook writes and signs it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRepo, cleanEnv, underFakeClaude, asKim } from './helpers.mjs';

const ZERO = '0'.repeat(40);
const refsOf = repo => `refs/heads/main ${repo.git('rev-parse', 'HEAD').stdout.trim()} refs/heads/main ${ZERO}\n`;

test('push-gate: Claude\'s push without Kim\'s "I authorize" is refused', () => {
  const repo = makeRepo({ commit: true });
  const r = repo.kit(['push-gate'], { env: cleanEnv({ CLAUDECODE: '1' }), input: refsOf(repo) });
  assert.equal(r.rc, 1);
  assert.match(r.stderr, /Claude may push only after Kim says "I authorize"/);
  repo.cleanup();
});

test('push-gate: dropping the variables does not help, a Claude parent process is enough', { skip: process.platform === 'win32' }, () => {
  const repo = makeRepo({ commit: true });
  const r = underFakeClaude(repo.dir, ['push-gate'], { input: refsOf(repo) });
  assert.equal(r.rc, 1, r.out);
  assert.match(r.stderr, /I authorize/);
  repo.cleanup();
});

test('push-gate: Kim\'s own push of his own commits passes; another author or an AI line is refused', t => {
  const repo = makeRepo({ commit: true });
  const ok = asKim(repo.dir, ['push-gate'], { input: refsOf(repo) });
  if (!ok) { t.skip('cannot leave the Claude parent process here'); repo.cleanup(); return; }
  assert.equal(ok.rc, 0, ok.out);
  repo.write('a.txt', '1\n');
  repo.git('add', '-A');
  repo.git('-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Claude', '-c', 'user.email=noreply@anthropic.com', 'commit', '-qm', 'feat: a');
  const other = asKim(repo.dir, ['push-gate'], { input: refsOf(repo) });
  assert.equal(other.rc, 1);
  assert.match(other.stderr, /author is Claude <noreply@anthropic\.com>/);
  assert.match(other.stderr, /committer is Claude/);
  repo.git('reset', '-q', '--soft', 'HEAD~1');
  repo.git('-c', 'core.hooksPath=/dev/null', 'commit', '-qm', 'feat: a\n\nCo-Authored-By: Claude <noreply@anthropic.com>');
  const ai = asKim(repo.dir, ['push-gate'], { input: refsOf(repo) });
  assert.equal(ai.rc, 1);
  assert.match(ai.stderr, /has an AI attribution line/);
  repo.cleanup();
});

test('isClaude: the process walk (the same on Windows, from PowerShell\'s table) finds Claude Code among the ancestors (S-4)', async () => {
  const { claudeInChain } = await import('../kit/.claude/kit/lib.mjs');
  const win = new Map([[40, { ppid: 30, name: 'node.exe', args: 'node .claude\\kit\\kit.mjs push-gate' }], [30, { ppid: 20, name: 'git.exe', args: 'git push' }],
    [20, { ppid: 10, name: 'node.exe', args: 'C:\\npm\\node_modules\\@anthropic-ai\\claude-code\\cli.js' }], [10, { ppid: 1, name: 'explorer.exe', args: '' }]]);
  assert.equal(claudeInChain(win, 40), true);
  win.delete(20);
  assert.equal(claudeInChain(win, 40), false);
  assert.equal(claudeInChain(new Map([[7, { ppid: 6, name: 'sh', args: '/bin/sh' }], [6, { ppid: 5, name: 'claude.exe', args: 'claude.exe' }]]), 7), true);
  assert.equal(claudeInChain(new Map([[7, { ppid: 6, name: 'sh', args: '/usr/local/bin/node /opt/homebrew/bin/claude --resume' }]]), 7), true);
  assert.equal(claudeInChain(new Map([[3, { ppid: 4, name: 'a', args: 'a' }], [4, { ppid: 3, name: 'b', args: 'b' }]]), 3), false, 'a loop ends');
});
