// The guard as a hook (the full case list is test/guard-cases.json, run by test/guard-suite.mjs), the danger table and the
// settings that carry the native half of the rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { makeRepo, cleanEnv, tempDir, KIT_REPO } from './helpers.mjs';

const hook = (repo, tool_input, tool_name = 'Bash') => spawnSync(process.execPath, [join(repo.dir, '.claude/hooks/guard.mjs')], {
  input: JSON.stringify({ session_id: 'gt', tool_name, tool_input }), encoding: 'utf8',
  env: cleanEnv({ CLAUDE_PROJECT_DIR: repo.dir, KIT_UNLOCK_DIR: tempDir('guard-unlock-') }),
});

test('guard: blocks with the rule id, logs the block, allows ordinary work', () => {
  const repo = makeRepo();
  for (const [command, id] of [['git push --force', 'git-force-push'], ['supabase functions deploy x', 'live-supabase'], ['git commit --no-veri -m x', 'git-no-verify'],
    ['gh api -X PATCH repos/a/b/git/refs/heads/main -f sha=1', 'gh-write'], ['git fetch --upload-pack=x .', 'git-exec-flag'], ['npx prisma migrate reset --force', 'live-prisma']]) {
    const r = hook(repo, { command });
    assert.equal(r.status, 2, command);
    assert.match(r.stderr, new RegExp(`^\\[${id}\\] `), command);
  }
  assert.match(repo.read('.claude/state/guard.log'), /git-force-push Bash git push --force/);
  assert.equal(hook(repo, { command: 'git status' }).status, 0);
  assert.equal(hook(repo, { command: 'supabase start' }).status, 0);
  assert.equal(hook(repo, { prompt: 'push it, I authorize' }, 'CronCreate').status, 2);
  assert.equal(hook(repo, { prompt: '/feature continue export' }, 'CronCreate').status, 0);
  repo.cleanup();
});

test('guard: input that is not JSON blocks', () => {
  const repo = makeRepo();
  const r = spawnSync(process.execPath, [join(repo.dir, '.claude/hooks/guard.mjs')], { input: 'not json', encoding: 'utf8', env: cleanEnv() });
  assert.equal(r.status, 2);
  repo.cleanup();
});

test('danger table: every entry names its rule, program and how it decides', async () => {
  const { DANGER } = await import(join(KIT_REPO, 'kit/.claude/kit/danger.mjs'));
  for (const d of DANGER) {
    assert.match(d.id, /^[a-z][\w-]+$/);
    assert.ok(d.cli instanceof RegExp && d.what, d.id);
    assert.ok(d.allow || d.block || d.test, d.id);
  }
});

test('settings: push asks Kim, connector writes and kit folders are denied, the sandbox fails closed', () => {
  const s = JSON.parse(readFileSync(join(KIT_REPO, 'merge/settings.json'), 'utf8'));
  const local = JSON.parse(readFileSync(join(KIT_REPO, 'merge/settings.local.json'), 'utf8'));
  assert.deepEqual(s.permissions.ask, ['Bash(git push *)']);
  for (const rule of ['mcp__*__execute_sql', 'mcp__*__apply_migration', 'mcp__*__run_sql*', 'mcp__*__*delete*', 'mcp__*__deploy*', 'mcp__*__create_project',
    'mcp__*__reset_*', 'mcp__*__restore_*', 'Read(**/.env)', 'Read(**/.env.*)', 'Edit(/.claude/kit/**)', 'Edit(/.claude/hooks/**)'])
    assert.ok(s.permissions.deny.includes(rule), rule);
  assert.ok(!s.permissions.allow.some(r => /^Bash\((supabase|node -e) \*\)$/.test(r)), 'no blanket supabase or node -e allow');
  const matcher = new RegExp(`^(${s.hooks.PreToolUse[0].matcher})$`);
  for (const tool of ['Bash', 'PowerShell', 'Agent', 'Write', 'CronCreate', 'ScheduleWakeup', 'SendMessage', 'RemoteTrigger', 'mcp__claude-code-remote__send_message']) assert.match(tool, matcher);
  assert.equal(local.sandbox.failIfUnavailable, true);
  assert.ok(!local.sandbox.excludedCommands.some(c => /docker|supabase \*|-g|--global|cargo install|pipx|uv tool|go install|git (fetch|pull) \*/.test(c)), local.sandbox.excludedCommands.join(', '));
});

test('app CI template: every action pinned by commit, a gitleaks job with a checked download (S-6, S-12)', () => {
  const ci = readFileSync(join(KIT_REPO, 'merge/ci.yml'), 'utf8');
  const uses = [...ci.matchAll(/uses:\s*(\S+)/g)].map(m => m[1]);
  assert.ok(uses.length > 5);
  for (const u of uses) assert.match(u, /@[0-9a-f]{40}$/, u);
  assert.match(ci, /\n {2}secrets:\n[\s\S]*?sha256sum -c -[\s\S]*?gitleaks git --redact/);
});
