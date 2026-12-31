import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { KIT_REPO } from './helpers.mjs';

const json = f => JSON.parse(readFileSync(join(KIT_REPO, f), 'utf8'));
const s = json('merge/settings.json'), local = json('merge/settings.local.json');

test('sandbox: code that runs outside the sandbox (hooks, kit, git hooks, CI, loop prompt) is not writable from inside it (V-SEC-1)', () => {
  const deny = local.sandbox.filesystem.denyWrite;
  for (const p of ['./.claude/hooks', './.claude/kit', './.claude/agents', './.claude/rules', './.claude/output-styles', './.claude/tools',
    './.githooks', './.husky', './.github/workflows', './.claude/loop.md']) assert.ok(deny.includes(p), p);
  for (const p of deny) assert.ok(/^\.\/[^*]+$/.test(p), `${p}: project-relative, no wildcard (sandbox paths take none)`);
});

test('PowerShell: off and denied in every mode, so no shell command skips the guard on Windows (V-SEC-2); subagent prompts are checked (V-SEC-11)', () => {
  assert.equal(s.env.CLAUDE_CODE_USE_POWERSHELL_TOOL, '0');
  assert.ok(s.permissions.deny.includes('PowerShell'));
  assert.match(s.hooks.PreToolUse[0].matcher, /(^|\|)Agent(\||$)/, 'a subagent prompt with the unlock words is checked too (V-SEC-11)');
});

test('rustup: only component, target and toolchain management is pre-approved or unsandboxed, never rustup run (V-SEC-3)', () => {
  const ok = /^rustup (component add|target add|toolchain install|update|show)( \*)?$/;
  for (const a of s.permissions.allow.filter(x => /rustup/.test(x))) assert.match(a.replace(/^Bash\((.*)\)$/, '$1'), ok, a);
  for (const e of local.sandbox.excludedCommands.filter(x => /rustup/.test(x))) assert.match(e, ok, e);
  assert.ok(s.permissions.allow.some(a => /rustup component add/.test(a)));
});

test('connectors: write tools named in the v7 review are denied or gated by "I authorize" (V-SEC-8)', async () => {
  const { gatedTool } = await import(join(KIT_REPO, 'kit/.claude/kit/danger.mjs'));
  const deny = s.permissions.deny.filter(d => d.startsWith('mcp__')).map(d => new RegExp(`^${d.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*')}$`));
  const denied = t => deny.some(re => re.test(t));
  for (const t of ['mcp__Neon__call_api', 'mcp__Neon__revoke_credential', 'mcp__Vercel__replace_domain_dns_records', 'mcp__Vercel__buy_domain',
    'mcp__Vercel__buy_credits', 'mcp__Vercel__update_project_protection_bypass', 'mcp__Zapier__github_create_or_update_file',
    'mcp__Zapier__github_delete_branch', 'mcp__Neon__delete_project'])
    assert.ok(denied(t), `${t}: denied`);
  for (const t of ['mcp__Neon__set_default_branch', 'mcp__Neon__finalize_branch_restore', 'mcp__Neon__complete_query_tuning', 'mcp__Neon__update_project',
    'mcp__Neon__suspend_postgres_endpoint', 'mcp__Supabase__run_notebook', 'mcp__Vercel__assign_alias', 'mcp__Vercel__update_project', 'mcp__Supabase__execute_sql'])
    assert.ok(!denied(t) && gatedTool(t), `${t}: gated (runs only after Kim's "I authorize")`);
  for (const t of ['mcp__Supabase__list_tables', 'mcp__Neon__describe_project', 'mcp__Vercel__get_deployment', 'mcp__Supabase__get_advisors'])
    assert.equal(denied(t) || !!gatedTool(t), false, t);
});
