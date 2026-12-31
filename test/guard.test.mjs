// The guard as a hook (the full case list is test/guard-cases.json, run by test/guard-suite.mjs), the danger table and the
// settings that carry the native half of the rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { makeRepo, cleanEnv, tempDir, KIT_REPO } from './helpers.mjs';
const { DANGER, GATED_MATCHER, gatedTool } = await import(join(KIT_REPO, 'kit/.claude/kit/danger.mjs'));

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

  for (const d of DANGER) {
    assert.match(d.id, /^[a-z][\w-]+$/);
    assert.ok(d.cli instanceof RegExp && d.what, d.id);
    assert.ok(d.allow || d.block || d.test, d.id);
  }
});

test('settings: the one gate (no push ask, live connector tools routed to the guard), the rest denied, the sandbox fails closed', () => {
  const s = JSON.parse(readFileSync(join(KIT_REPO, 'merge/settings.json'), 'utf8'));
  const local = JSON.parse(readFileSync(join(KIT_REPO, 'merge/settings.local.json'), 'utf8'));
  assert.deepEqual(s.permissions.ask, [], 'a native ask rule would add a click on top of "I authorize"');
  const native = [...s.permissions.deny, ...s.permissions.ask].map(r => new RegExp(`^${r.replace(/[.+^${}()|\\[\]]/g, '\\$&').replace(/\*/g, '.*')}$`));
  const hit = t => native.some(re => re.test(t));
  const matcher = new RegExp(`^(${s.hooks.PreToolUse[0].matcher})$`);
  for (const t of ['mcp__Supabase__execute_sql', 'mcp__Supabase__apply_migration', 'mcp__Neon__run_sql_transaction', 'mcp__Vercel__deploy_to_vercel', 'mcp__TickTick__delete_task',
    'mcp__Supabase__create_branch', 'mcp__Neon__reset_from_parent', 'mcp__Supabase__restore_project', 'mcp__Vercel__update_project', 'mcp__Neon__set_default_branch']) {
    assert.equal(hit(t), false, `${t}: a native rule would stop "I authorize" from letting it run`);
    assert.match(t, matcher, `${t}: the guard must see it`);
  }
  for (const t of ['mcp__Vercel__buy_domain', 'mcp__Supabase__confirm_cost', 'mcp__Neon__revoke_credential', 'mcp__Neon__rotate_credential', 'mcp__Neon__create_credential',
    'mcp__Neon__reset_postgres_role_password', 'mcp__Vercel__create_project_env', 'mcp__Neon__call_api', 'mcp__Vercel__replace_domain_dns_records',
    'mcp__Vercel__update_project_protection_bypass', 'mcp__Neon__delete_project', 'mcp__Vercel__set_organization_spending_limit', 'mcp__Supabase__create_edge_function_secret',
    'mcp__plugin_engineering_github__create_or_update_file', 'mcp__plugin_engineering_github__push_files', 'mcp__plugin_engineering_github__merge_pull_request',
    'mcp__plugin_engineering_github__create_pull_request', 'mcp__plugin_engineering_github__update_pull_request_branch', 'mcp__plugin_engineering_github__create_repository',
    'mcp__Zapier__github_create_or_update_file', 'mcp__Zapier__github_delete_branch', 'mcp__Zapier__github_submit_review'])
    assert.equal(hit(t), true, `${t}: money, credentials, secrets, DNS, project deletes and GitHub repo writes stay denied`);
  for (const t of ['mcp__Zapier__github_find_issue', 'mcp__Zapier__github_get_file_contents', 'mcp__Supabase__list_tables', 'mcp__Neon__get_connection_string'])
    assert.equal(hit(t), false, `${t}: reads pass`);
  for (const f of ['.env', 'apps/web/.env.local', '.env.production.local', '.env.production', '.env.development', 'x.pem'])
    assert.ok(s.permissions.deny.some(r => new RegExp(`^Read\\(${r.slice(5, -1).replace(/[.+^${}()|\\[\]]/g, '\\$&').replace(/\*\*\//g, '\0').replace(/\*/g, '[^/]*').replace(/\0/g, '(.*/)?')}\\)$`).test(`Read(${f})`)), f);
  assert.ok(!s.permissions.deny.some(r => /^Read\((\*\*\/)?\.env\.\*\)$|!/.test(r)), '.env.example stays readable, and rules take no !');
  for (const rule of ['Edit(/.claude/kit/**)', 'Edit(/.claude/hooks/**)', 'PowerShell']) assert.ok(s.permissions.deny.includes(rule), rule);
  assert.ok(!s.permissions.allow.some(r => /^Bash\((supabase|node -e) \*\)$/.test(r)), 'no blanket supabase or node -e allow');
  for (const tool of ['Bash', 'Agent', 'Write', 'CronCreate', 'ScheduleWakeup', 'SendMessage', 'RemoteTrigger', 'mcp__claude-code-remote__send_message']) assert.match(tool, matcher);
  for (const tool of ['Read', 'Grep', 'Glob', 'PowerShell']) assert.doesNotMatch(tool, matcher, `${tool}: deny rules cover it natively (v7.5)`);
  assert.equal(s.hooks.PreToolUse[0].hooks[0].onFailure, 'block', 'a guard that fails or times out blocks');
  assert.equal(local.sandbox.failIfUnavailable, true);
  assert.ok(!local.sandbox.excludedCommands.some(c => /docker|supabase \*|-g|--global|cargo install|pipx|uv tool|go install|git (fetch|pull) \*/.test(c)), local.sandbox.excludedCommands.join(', '));
});

test('danger.mjs: settings.json routes exactly the gated connector tools to the guard; every live CLI but gh and rustup is gated', () => {
  const s = JSON.parse(readFileSync(join(KIT_REPO, 'merge/settings.json'), 'utf8'));
  assert.ok(s.hooks.PreToolUse[0].matcher.endsWith(`|${GATED_MATCHER}`), 'matcher = the fixed tools + GATED_MATCHER');
  assert.deepEqual(DANGER.filter(d => !d.gate).map(d => d.id), ['gh-write', 'rustup-run', 'github-api']);
  assert.equal(gatedTool('mcp__Supabase__apply_migration'), 'apply_migration');
  assert.equal(gatedTool('mcp__Supabase__list_tables'), '');
  assert.equal(gatedTool('apply_migration'), '', 'only connector tools');
});

test('app CI template: live migrations only in db-apply, on main, after the rehearsal and a backup; the rehearsal has no live URL', () => {
  const ci = readFileSync(join(KIT_REPO, 'merge/ci.yml'), 'utf8');
  const job = name => (ci.split(/\n {2}(?=[\w-]+:\n)/).find(b => b.startsWith(`${name}:`)) || '');
  const rehearsal = job('db-rehearsal'), apply = job('db-apply'), health = job('deploy-health');
  assert.match(rehearsal, /supabase start[\s\S]*kit\.mjs db rehearse/);
  assert.doesNotMatch(rehearsal, /SUPABASE_DB_URL|db push|--linked/, 'nothing live in the rehearsal');
  assert.match(apply, /needs: \[[^\]]*db-rehearsal[^\]]*\]/);
  assert.match(apply, /if: \$\{\{ github\.ref == 'refs\/heads\/main' && github\.event_name == 'push' \}\}/);
  assert.match(apply, /cancel-in-progress: false/);
  assert.ok(apply.indexOf('db dump') > 0 && apply.indexOf('db dump') < apply.indexOf('db push'), 'the backup comes before the apply');
  assert.match(apply, /upload-artifact[\s\S]*retention-days: 7/);
  assert.equal((ci.match(/db push/g) || []).length, 1, 'one live write in the whole template');
  assert.doesNotMatch(ci, /--linked/);
  assert.match(health, /kit\.mjs health --sha "\$GITHUB_SHA"/);
  assert.match(health, /if: failure\(\)/);
  for (const sum of ci.match(/sha256sum -c -/g) || []) assert.ok(sum);
  assert.equal((ci.match(/age-v1\.4\.0-linux-amd64\.tar\.gz/g) || []).length, (ci.match(/63d2f666efd5456eff86c956449ecb322f2b6eb6c5a5af4714ebb318650867cd {2}age\.tgz/g) || []).length, 'every age download is checksum-checked');
});

test('app CI template: every action pinned by commit, a gitleaks job with a checked download (S-6, S-12)', () => {
  const ci = readFileSync(join(KIT_REPO, 'merge/ci.yml'), 'utf8');
  const uses = [...ci.matchAll(/uses:\s*(\S+)/g)].map(m => m[1]);
  assert.ok(uses.length > 5);
  for (const u of uses) assert.match(u, /@[0-9a-f]{40}$/, u);
  assert.match(ci, /\n {2}secrets:\n[\s\S]*?sha256sum -c -[\s\S]*?gitleaks git --redact/);
});
