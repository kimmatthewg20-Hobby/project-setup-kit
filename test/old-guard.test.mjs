// The first /project-setup update runs behind the OLD kit's guard (the repo still has v6.9's hooks). That guard reads every
// script a command runs and blocks one whose text looks like a push, so tools/*.mjs must never read as one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { makeRepo, run, cleanEnv, tempDir, KIT_REPO } from './helpers.mjs';

const show = rel => spawnSync('git', ['show', `v6.9:${rel}`], { cwd: KIT_REPO, encoding: 'utf8' });

test('update: v6.9\'s guard lets node <KIT>/tools/kit.mjs update run during /project-setup', t => {
  if (show('files/kit/.claude/hooks/guard.js').status !== 0) return t.skip('tag v6.9 is not in this clone (fetch tags to run it)');
  const repo = makeRepo({ install: false, identity: false });
  for (const f of ['guard.js', 'prompt.js', 'unlock.js', 'package.json']) repo.write(`.claude/hooks/${f}`, show(`files/kit/.claude/hooks/${f}`).stdout);
  const env = cleanEnv({ CLAUDE_PROJECT_DIR: repo.dir, KIT_UNLOCK_DIR: tempDir('kit-unlock-') });
  const hook = (f, input) => run(process.execPath, [repo.path(`.claude/hooks/${f}`)], { cwd: repo.dir, env, input: JSON.stringify({ session_id: 's1', cwd: repo.dir, ...input }) });
  assert.equal(hook('prompt.js', { hook_event_name: 'UserPromptSubmit', prompt: '/project-setup update' }).rc, 0);
  const k = join(KIT_REPO, 'tools/kit.mjs');
  for (const cmd of [`node ${k} update .`, `node ${k} update . --dry-run`, `node ${k} move --signed`, `node ${k} move --tag v1.2 --commit ${'0'.repeat(40)}`, `node ${k} sandbox`]) {
    const r = hook('guard.js', { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: cmd } });
    assert.equal(r.rc, 0, `${cmd}: ${r.out}`);
  }
  const push = hook('guard.js', { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'git push origin main' } });
  assert.equal(push.rc, 2, 'the old guard still blocks a real push (the probe is live)');
  repo.cleanup();
});
