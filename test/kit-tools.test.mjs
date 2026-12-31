// tools/kit.mjs install and update: byte-exact copy, git hooks, settings merge, .gitignore, migrations from v6.x.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import { makeRepo, KIT_REPO, KIM } from './helpers.mjs';
import { mergeSettings, hookText, gitignoreText } from '../tools/kit.mjs';
import { MIGRATIONS, V6_PATHS, V6_LINES, KIT_SECTION, lineHash } from '../tools/migrate.mjs';

const VERSION = readFileSync(join(KIT_REPO, 'VERSION'), 'utf8').trim();
const manifest = JSON.parse(readFileSync(join(KIT_REPO, 'kit/.claude/kit/manifest.json'), 'utf8'));
const json = (repo, rel) => JSON.parse(repo.read(rel));
// Every file in the work tree (not .git), with its bytes: equal snapshots = nothing changed.
const snapshot = dir => {
  const walk = d => readdirSync(d).flatMap(n => (n === '.git' ? [] : statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
  return Object.fromEntries(walk(dir).sort().map(p => [relative(dir, p), readFileSync(p, 'utf8')]));
};

test('install: fresh TypeScript repo gets kit files, git hooks, settings, .gitignore, REVIEW.md and the version', () => {
  const repo = makeRepo({ install: false, files: { 'package.json': '{"name":"app","scripts":{"test":"vitest run","typecheck":"tsc --noEmit"}}\n', 'tsconfig.json': '{}\n' } });
  const r = repo.install();
  assert.equal(r.rc, 0, r.out);
  for (const f of Object.keys(manifest.files)) assert.ok(repo.exists(f), f);
  assert.equal(json(repo, '.claude/kit.json').version, VERSION);
  assert.ok(statSync(repo.path('.claude/hooks/run.sh')).mode & 0o100);
  // no husky in package.json: .githooks with core.hooksPath, every hook calling the CLI, set -e so any failing line blocks
  assert.equal(repo.git('config', '--get', 'core.hooksPath').stdout.trim(), '.githooks');
  assert.equal(repo.read('.githooks/pre-push'), '#!/bin/sh\nset -e\nnode .claude/kit/kit.mjs push-gate\nnode .claude/kit/kit.mjs check\n');
  assert.match(repo.read('.githooks/pre-commit'), /check --only format,lint --if-present\nnode \.claude\/kit\/kit\.mjs secrets\n.*learned\n.*deps --staged\n.*data --staged\n$/s);
  assert.match(repo.read('.githooks/commit-msg'), /identity "\$1"\nnode \.claude\/kit\/kit\.mjs floor "\$1"\n$/);
  assert.ok(statSync(repo.path('.githooks/commit-msg')).mode & 0o100);
  const s = json(repo, '.claude/settings.json');
  assert.deepEqual(s.permissions.ask, []); // the one gate: no click on top of "I authorize"
  assert.ok(s.hooks.PreToolUse.some(e => e.hooks.some(h => h.command.includes('guard.mjs'))));
  assert.equal(repo.exists('.claude/settings.local.json'), false); // --no-sandbox (helpers): not a Mac
  assert.match(repo.read('.gitignore'), /^playwright-report\/\n.*\.stryker-tmp\/\n\n# >>> AI tooling/s);
  assert.match(repo.read('.gitignore'), /\n\.claude\/state\/\n.*\.trash\/\n.*# <<< AI tooling\n$/s);
  assert.ok(repo.exists('REVIEW.md'));
  // run again: nothing changes; --check passes; a changed kit file fails --check and comes back on install
  const before = snapshot(repo.dir);
  assert.match(repo.install().stdout, /nothing to change/);
  assert.deepEqual(snapshot(repo.dir), before);
  assert.equal(repo.install(['--check']).rc, 0);
  repo.write('.claude/kit/stacks.mjs', '// changed\n');
  assert.equal(repo.install(['--check']).rc, 1);
  assert.match(repo.install().stdout, /UPDATED +\.claude\/kit\/stacks\.mjs/);
  repo.cleanup();
});

test('install: fresh Rust repo gets .githooks, target/ ignored, and real check steps', () => {
  const repo = makeRepo({ install: false, files: { 'Cargo.toml': '[package]\nname = "app"\nversion = "0.1.0"\nedition = "2021"\n', 'src/main.rs': 'fn main() {}\n' } });
  assert.equal(repo.install().rc, 0);
  assert.match(repo.read('.gitignore'), /^target\/\n\n# >>> AI tooling/);
  assert.doesNotMatch(repo.read('.gitignore'), /playwright-report/);
  assert.ok(repo.exists('.githooks/pre-push'));
  const list = repo.kit(['check', '--list']);
  assert.match(list.stdout, /^format .*cargo fmt/m);
  assert.match(list.stdout, /^test .*cargo test/m);
  repo.cleanup();
});

test('install: fresh Python repo gets every kit file, .githooks, .venv/ and __pycache__/ ignored, and pytest as its test step', () => {
  const repo = makeRepo({ install: false, files: { 'pyproject.toml': '[project]\nname = "app"\nversion = "0.1.0"\n', 'tests/test_app.py': 'def test_ok():\n    assert True\n' } });
  const r = repo.install();
  assert.equal(r.rc, 0, r.out);
  for (const f of Object.keys(manifest.files)) assert.ok(repo.exists(f), f);
  assert.match(repo.read('.gitignore'), /^\.venv\/\n__pycache__\/\n/m);
  assert.ok(repo.exists('.githooks/pre-commit'));
  assert.match(repo.kit(['check', '--list']).stdout, /^test .*pytest/m);
  repo.cleanup();
});

test('Node floor: doctor\'s NODE_MIN is the lowest Node the kit CI tests, and the docs say the same', () => {
  const min = Number(readFileSync(join(KIT_REPO, 'kit/.claude/kit/cmd/doctor.mjs'), 'utf8').match(/NODE_MIN = (\d+)/)[1]);
  const ci = readFileSync(join(KIT_REPO, '.github/workflows/ci.yml'), 'utf8');
  assert.equal(Math.min(...[...ci.matchAll(/node(?:-version)?: \$?\{?\{?[^\n]*?(\d{2})\b/g)].map(m => Number(m[1]))), min, 'CI runs the oldest Node doctor accepts');
  for (const f of ['SKILL.md', 'kit/.claude/kit/GUIDE.md']) assert.match(readFileSync(join(KIT_REPO, f), 'utf8'), new RegExp(`Node ${min}\\+`), f);
});

test('install: the setup commit of every kit file passes the kit\'s own git hooks (secret scan included)', () => {
  const repo = makeRepo({ files: { 'package.json': '{"name":"app","type":"module","scripts":{"lint":"node -e 0","test":"node --test"}}\n' } });
  repo.git('add', '-A');
  const r = repo.git('commit', '-qm', 'setup: project-setup kit');
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
  repo.cleanup();
});

test('install --dry-run writes nothing; a settings file it cannot parse stops it before any write', () => {
  const repo = makeRepo({ install: false });
  const before = snapshot(repo.dir);
  const r = repo.install(['--dry-run']);
  assert.equal(r.rc, 0);
  assert.match(r.stdout, /NEW +\.claude\/kit\/kit\.mjs/);
  assert.match(r.stdout, /dry run: nothing written/);
  assert.deepEqual(snapshot(repo.dir), before);
  assert.equal(repo.git('config', '--get', 'core.hooksPath').stdout.trim(), '');
  repo.write('.claude/settings.json', '{"model": "opus",}\n');
  const bad = repo.install();
  assert.equal(bad.rc, 2);
  assert.match(bad.stderr, /settings\.json is not valid JSON/);
  assert.equal(repo.exists('.claude/kit/kit.mjs'), false);
  repo.cleanup();
});

test('install: Husky repo keeps Kim\'s hook lines, the push gate runs first, prepare is added', () => {
  const repo = makeRepo({ install: false, files: {
    'package.json': '{"name":"app","devDependencies":{"husky":"^9.0.0"}}\n',
    '.husky/pre-commit': 'npx lint-staged\n',
    '.husky/pre-push': 'npm run e2e\n',
  } });
  assert.equal(repo.install().rc, 0);
  assert.equal(repo.read('.husky/pre-commit'), 'npx lint-staged\nnode .claude/kit/kit.mjs secrets\nnode .claude/kit/kit.mjs learned\nnode .claude/kit/kit.mjs deps --staged\nnode .claude/kit/kit.mjs data --staged\n');
  assert.equal(repo.read('.husky/pre-push'), 'node .claude/kit/kit.mjs push-gate\nnode .claude/kit/kit.mjs check\nnpm run e2e\n');
  assert.equal(json(repo, 'package.json').scripts.prepare, 'husky');
  assert.equal(repo.exists('.githooks'), false);
  repo.cleanup();
});

test('install --sandbox merges settings.local.json with the KIT path and keeps Kim\'s own entries', () => {
  const k = KIT_REPO.replace(/\\/g, '/'), oldPull = `git -C ${k} pull --ff-only`; // v7.0 wrote it; pinned releases drop it
  // v7.1 and v7.2 wrote these two; the sandbox never honored them (a command starting git -C stays sandboxed), so they go too
  const oldGitC = [`git -C ${k} fetch --tags origin`, `git -C ${k} checkout --detach *`];
  const repo = makeRepo({ install: false, files: { '.claude/settings.local.json': JSON.stringify({ permissions: { allow: ['Bash(make *)'] }, sandbox: { excludedCommands: ['node scripts/install-tool.mjs *', 'make deploy-local', oldPull, ...oldGitC] } }) } });
  assert.equal(repo.install(['--sandbox']).rc, 0);
  const l = json(repo, '.claude/settings.local.json');
  assert.deepEqual(l.permissions.allow, ['Bash(make *)']);
  assert.equal(l.sandbox.failIfUnavailable, true);
  assert.ok(l.sandbox.excludedCommands.includes('make deploy-local'));
  assert.ok(!l.sandbox.excludedCommands.includes('node scripts/install-tool.mjs *'));
  assert.ok(!l.sandbox.excludedCommands.includes(oldPull));
  for (const c of oldGitC) assert.ok(!l.sandbox.excludedCommands.includes(c), c);
  assert.ok(l.sandbox.excludedCommands.includes(`node ${k}/tools/kit.mjs *`), 'one entry covers every kit step');
  assert.ok(l.sandbox.filesystem.denyRead.includes('~/.config/project-setup-kit'));
  repo.cleanup();
});

test('settings merge: kit keys win, Kim\'s keys and hooks stay, removed entries go (the v7.4 push ask too), blockReads stays', () => {
  const kim = {
    model: 'opus', env: { FOO: '1' }, statusLine: { type: 'command', command: 'node "$CLAUDE_PROJECT_DIR/.claude/hooks/statusline.js"' },
    permissions: { defaultMode: 'acceptEdits', blockReadsOutsideWorkingDirectories: true, allow: ['Bash(node *)', 'Bash(node scripts/*)', 'Bash(make *)'], ask: ['Bash(git push *)', 'Bash(git push origin main)'] },
    hooks: {
      PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'sh "$CLAUDE_PROJECT_DIR/.claude/hooks/run.sh" guard.js || exit 2' }, { type: 'command', command: './my-hook.sh' }] }],
      Notification: [{ hooks: [{ type: 'command', command: 'say done' }] }],
    },
  };
  const kit = { model: 'sonnet', permissions: { allow: ['Bash(git *)'], ask: [] }, hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'sh "$CLAUDE_PROJECT_DIR/.claude/hooks/run.sh" guard.mjs || exit 2' }] }] } };
  const out = mergeSettings(kim, kit);
  assert.equal(out.model, 'sonnet');
  assert.deepEqual(out.env, { FOO: '1' });
  assert.equal(out.statusLine, undefined); // the old kit status line; the template has none
  assert.equal(out.permissions.defaultMode, undefined); // acceptEdits came from the kit and the kit dropped it
  assert.equal(out.permissions.blockReadsOutsideWorkingDirectories, true);
  assert.deepEqual(out.permissions.allow, ['Bash(make *)', 'Bash(git *)']);
  assert.deepEqual(out.permissions.ask, ['Bash(git push origin main)']); // the kit's old push ask goes; Kim's own rule stays
  assert.deepEqual(out.hooks.PreToolUse.map(e => e.hooks.map(h => h.command)), [['./my-hook.sh'], ['sh "$CLAUDE_PROJECT_DIR/.claude/hooks/run.sh" guard.mjs || exit 2']]);
  assert.deepEqual(out.hooks.Notification, kim.hooks.Notification);
  assert.deepEqual(mergeSettings(out, kit), out); // idempotent
  assert.equal(mergeSettings({ permissions: { defaultMode: 'plan' } }, kit).permissions.defaultMode, 'plan'); // Kim's own mode stays
});

test('hook and .gitignore text are stable on a second pass', () => {
  for (const name of ['pre-commit', 'commit-msg', 'pre-push', 'post-commit']) {
    const once = hookText('#!/bin/sh\nnode scripts/check.mjs --skip test\nnode scripts/quality-ratchet.mjs\necho hi\n', name, { githooks: true });
    assert.equal(hookText(once, name, { githooks: true }), once, name);
    assert.doesNotMatch(once, /scripts\/|ratchet/);
  }
  const gi = gitignoreText('node_modules\n\n\n# >>> AI tooling (managed by project-setup v5)\n.env\n# <<< AI tooling\ndist/\n', ['node']);
  assert.equal(gitignoreText(gi, ['node']), gi);
  assert.match(gi, /^node_modules\nplaywright-report\//);
  assert.match(gi, /# <<< AI tooling\ndist\/\n$/);
});

// A repo as a v6.9 install left it: the v6.9 kit files (from the tag when this clone has it), Husky lines calling scripts/,
// v6.9 settings, worker tiers, the ratchet baseline, usageGuard/untilDone, a learned rule and Kim's own CLAUDE.md text.
function v69Repo() {
  const repo = makeRepo({ install: false, files: { 'package.json': '{"name":"app","scripts":{"test":"node --test"},"devDependencies":{"husky":"^9.0.0"}}\n' } });
  const tagged = spawnSync('git', ['rev-parse', '-q', '--verify', 'v6.9^{commit}'], { cwd: KIT_REPO }).status === 0;
  const paths = tagged
    ? spawnSync('git', ['ls-tree', '-r', '--name-only', 'v6.9', 'files/kit'], { cwd: KIT_REPO, encoding: 'utf8' }).stdout.trim().split('\n').map(p => p.slice('files/kit/'.length))
    : V6_PATHS.filter(p => !/worker-|ship|route|set-models|prove|proof-gate/.test(p));
  for (const p of paths) repo.write(p, tagged ? spawnSync('git', ['show', `v6.9:files/kit/${p}`], { cwd: KIT_REPO, encoding: 'utf8' }).stdout : `// v6.9 ${p}\n`);
  repo.write('scripts/learned-checks.json', JSON.stringify({ rules: [{ id: 'no-console-log', why: 'twice', files: ['src/**'], pattern: 'console\\.log', message: 'use the logger' }] }, null, 2));
  for (const t of ['sonnet-low', 'sonnet', 'opus', 'opus-high', 'fable']) repo.write(`.claude/agents/worker-${t}.md`, `---\nname: worker-${t}\n---\n`);
  repo.write('.claude/models.json', '{"fable": false}\n');
  repo.write('quality-baseline.json', '{"files": {}}\n');
  repo.write('.husky/pre-commit', 'npx lint-staged\nnode scripts/secret-scan.mjs\nnode scripts/learned-checks.mjs\nnode scripts/dep-check.mjs --staged\n');
  repo.write('.husky/commit-msg', 'node scripts/commit-identity.mjs "$1"\nnode scripts/floor-guard.mjs "$1"\n');
  repo.write('.husky/pre-push', 'node scripts/push-gate.mjs\nnode scripts/check.mjs --skip build\n');
  repo.write('.husky/post-commit', 'node scripts/trash.mjs --empty --quiet || true\n');
  repo.write('.claude/kit.json', JSON.stringify({ version: '6.9', swarm: false, maxAgents: 5,
    usageGuard: { normalAt5h: 80, normalAt7d: 90, smallAt5h: 60, smallBatch: 3 }, autogrill: { maxSlices: 6, maxTickets: 40 },
    feature: { afterGrill: 'ask' }, fix: { afterDiagnosis: 'ask' }, untilDone: { stopAt5h: 85, stopAt7d: 95, weeklyNetAt: 70 },
    mutation: { off: true }, review: { per: 'ticket' }, install: { brewTaps: [], allowPackages: [] } }, null, 2));
  repo.write('.claude/settings.json', JSON.stringify({
    model: 'sonnet', outputStyle: 'Caveman',
    statusLine: { type: 'command', command: 'sh "$CLAUDE_PROJECT_DIR/.claude/hooks/run.sh" statusline.js', refreshInterval: 60 },
    permissions: { defaultMode: 'acceptEdits', allow: ['Bash(git *)', 'Bash(node scripts/*)', 'Bash(node .claude/tools/*)', 'Bash(make *)'], deny: ['Read(./.env)'] },
    hooks: {
      SessionStart: [{ hooks: [{ type: 'command', command: 'sh "$CLAUDE_PROJECT_DIR/.claude/hooks/run.sh" session.js', timeout: 600 }] }],
      UserPromptSubmit: [{ hooks: [{ type: 'command', command: 'sh "$CLAUDE_PROJECT_DIR/.claude/hooks/run.sh" prompt.js' }] }],
      PreToolUse: [{ matcher: 'Bash|Write|Edit', hooks: [{ type: 'command', command: 'sh "$CLAUDE_PROJECT_DIR/.claude/hooks/run.sh" guard.js || exit 2' }] }],
      Notification: [{ hooks: [{ type: 'command', command: 'say done' }] }],
    },
  }, null, 2));
  repo.write('.github/workflows/ci.yml', [
    'jobs:', '  kit:', '    steps:', '      - uses: actions/checkout@v4',
    "      - name: Kim is the only author", "        if: ${{ hashFiles('scripts/commit-identity.mjs') != '' }}", '        run: node scripts/commit-identity.mjs --range "$RANGE"',
    '      - name: Quality ratchet (report only)', '        continue-on-error: true', '        run: node scripts/quality-ratchet.mjs --check',
    '      - name: Learned checks', '        run: node scripts/learned-checks.mjs', ''].join('\n'));
  repo.write('.gitignore', 'node_modules/\n\n# >>> AI tooling (managed by project-setup v5)\n.env\n.env.*\n!.env.example\n.claude/state/\n# <<< AI tooling\n');
  repo.write('CLAUDE.md', '# App\n\n## Stack (do not change without asking)\nNext.js, Supabase. Kim\'s own line.\n\n## How code is written\n- kit text\n\n## Learned rules\n- never call the payroll API twice\n\n## Agent skills\nissue tracker: local\n');
  repo.write('REVIEW.md', '# Review\nKim\'s own review rules.\n');
  repo.write('.claude/identity.json', JSON.stringify(KIM));
  repo.commit('v6.9 install');
  return repo;
}

test('update: a v6.9 repo moves to the v7 layout; old files gone, learned rule, budget and Kim\'s text kept', () => {
  const repo = v69Repo();
  const kimClaudeMd = repo.read('CLAUDE.md');
  const r = repo.tool('update');
  assert.equal(r.rc, 0, r.out);
  // kit files that left the kit are in .trash/kit-update/, not deleted for good
  for (const gone of ['scripts/check.mjs', 'scripts/quality-ratchet.mjs', '.claude/hooks/guard.js', '.claude/hooks/package.json',
    '.claude/tools/test-hooks.mjs', '.claude/tools/apply-models.mjs', '.claude/agents/worker-opus.md', '.claude/models.json', 'quality-baseline.json', 'scripts/learned-checks.json', '.claude/KIT-GUIDE.md']) {
    assert.equal(repo.exists(gone), false, gone);
  }
  assert.ok(repo.exists('.trash/kit-update/scripts/check.mjs'));
  assert.ok(repo.exists('.claude/kit/GUIDE.md')); // the guide moved into the kit folder
  assert.equal(repo.exists('scripts'), false); // emptied folder removed
  assert.equal(repo.exists('.claude/tools'), false);
  assert.match(r.stdout, /REMOVED +\.claude\/hooks\/guard\.js/);
  assert.match(r.stdout, /MIGRATED learned checks .*\(1 rule\(s\) kept\)/);
  for (const f of Object.keys(manifest.files)) if (!manifest.keep.includes(f)) assert.ok(repo.exists(f), f);
  // learned rule carried over; kit.json migrated and valid
  assert.deepEqual(json(repo, '.claude/learned-checks.json').rules.map(x => x.id), ['no-console-log']);
  const cfg = json(repo, '.claude/kit.json');
  assert.equal(cfg.version, VERSION);
  assert.equal(cfg.usageGuard, undefined);
  assert.equal(cfg.untilDone, undefined);
  const defaults = JSON.parse(readFileSync(join(KIT_REPO, 'kit/.claude/kit/defaults.json'), 'utf8')).budget;
  const old = { normalAt5h: 80, normalAt7d: 90, smallAt5h: 60, smallBatch: 3, stopAt5h: 85, stopAt7d: 95, weeklyNetAt: 70 };
  assert.deepEqual(cfg.budget, Object.fromEntries(Object.entries(old).filter(([k, v]) => k in defaults && v !== defaults[k]))); // only Kim's own values
  assert.equal(cfg.budget.stopAt7d, 95);
  assert.deepEqual(cfg.stages, { mutation: 'off', review: 'ticket' });
  assert.equal(cfg.mutation, undefined);
  assert.equal(cfg.review, undefined);
  assert.equal(repo.kit(['check', '--list']).stderr, ''); // no kit.json errors
  // git hooks call the CLI; Kim's lint-staged and his --skip stay; the push gate runs first
  assert.equal(repo.read('.husky/pre-commit'), 'npx lint-staged\nnode .claude/kit/kit.mjs secrets\nnode .claude/kit/kit.mjs learned\nnode .claude/kit/kit.mjs deps --staged\nnode .claude/kit/kit.mjs data --staged\n');
  assert.equal(repo.read('.husky/pre-push'), 'node .claude/kit/kit.mjs push-gate\nnode .claude/kit/kit.mjs check --skip build\n');
  assert.equal(repo.read('.husky/post-commit'), 'node .claude/kit/kit.mjs trash --empty --quiet || true\n');
  // settings: .js kit hooks replaced by the .mjs ones, Kim's hook and allow rule kept, old node rules gone, push asks
  const s = repo.read('.claude/settings.json');
  assert.doesNotMatch(s, /\.js"|\.js \|\||\.js"\s*$|statusline\.js|guard\.js|node scripts|node \.claude\/tools/);
  assert.match(s, /guard\.mjs/);
  assert.match(s, /say done/);
  assert.match(s, /Bash\(make \*\)/);
  assert.doesNotMatch(s, /Bash\(git push \*\)/); // v7.5: the one gate dropped the old push ask rule
  assert.equal(JSON.parse(s).permissions.defaultMode, undefined); // the old kit's acceptEdits switched auto mode off
  // CI points at the CLI, the ratchet step is gone; .gitignore block replaced in place
  const ci = repo.read('.github/workflows/ci.yml');
  assert.doesNotMatch(ci, /ratchet|scripts\//);
  assert.match(ci, /node \.claude\/kit\/kit\.mjs identity --range "\$RANGE"/);
  assert.match(ci, /- name: Learned checks\n        run: node \.claude\/kit\/kit\.mjs learned/);
  assert.match(repo.read('.gitignore'), /^node_modules\/\n.*\n# >>> AI tooling \(managed by the project-setup kit\)\n/s);
  assert.doesNotMatch(repo.read('.gitignore'), /project-setup v5/);
  // Kim's files: CLAUDE.md untouched while the kit has no .claude/rules/kit.md, REVIEW.md kept
  if (!manifest.files['.claude/rules/kit.md']) assert.equal(repo.read('CLAUDE.md'), kimClaudeMd);
  assert.equal(repo.read('REVIEW.md'), '# Review\nKim\'s own review rules.\n');
  repo.cleanup();
});

test('update twice: the second run changes nothing', () => {
  const repo = v69Repo();
  assert.equal(repo.tool('update').rc, 0);
  const before = snapshot(repo.dir);
  const again = repo.tool('update');
  assert.equal(again.rc, 0);
  assert.match(again.stdout, /nothing to change/);
  assert.doesNotMatch(again.stdout, /^(NEW|UPDATED|REMOVED|MIGRATED|WROTE) /m);
  assert.deepEqual(snapshot(repo.dir), before);
  repo.cleanup();
});

// v6.9 wrote these; v7 dropped them because they let Claude reach live systems, global installs or .env files in subfolders.
const V69_DROPPED = {
  allow: ['Bash(supabase *)', 'Bash(node -e *)', 'Bash(rustup *)', 'Bash(rustup component *)'],
  deny: ['Read(./.env)', 'Read(./.env.*)', 'mcp__*__delete_*'],
  excluded: ['git fetch *', 'git pull *', 'supabase *', 'docker *', 'npm install -g *', 'npm i -g *', 'npm install --global *',
    'pnpm add -g *', 'cargo install *', 'pipx install *', 'uv tool install *', 'go install *', 'rustup *'],
};
test('update: a v6.9 repo loses the settings entries the kit dropped (v7, v7.5) and gets the new deny and sandbox entries', () => {
  const repo = v69Repo();
  const s69 = json(repo, '.claude/settings.json');
  s69.permissions.allow.push(...V69_DROPPED.allow);
  s69.permissions.deny.push(...V69_DROPPED.deny.filter(d => !s69.permissions.deny.includes(d)));
  repo.write('.claude/settings.json', JSON.stringify(s69, null, 2));
  repo.write('.claude/settings.local.json', JSON.stringify({ sandbox: { enabled: true, excludedCommands: [...V69_DROPPED.excluded, 'make deploy-local'],
    filesystem: { denyRead: ['~/.ssh'] } } }, null, 2));
  repo.commit('v6.9 settings');
  const r = repo.tool('update', ['--sandbox']);
  assert.equal(r.rc, 0, r.out);
  const s = json(repo, '.claude/settings.json'), l = json(repo, '.claude/settings.local.json');
  for (const v of V69_DROPPED.allow) assert.ok(!s.permissions.allow.includes(v), v);
  for (const v of V69_DROPPED.deny) assert.ok(!s.permissions.deny.includes(v), v);
  for (const v of V69_DROPPED.excluded) assert.ok(!l.sandbox.excludedCommands.includes(v), v);
  assert.ok(s.permissions.allow.includes('Bash(make *)')); // Kim's own entries stay
  assert.ok(l.sandbox.excludedCommands.includes('make deploy-local'));
  assert.deepEqual(s.permissions.ask, []);
  for (const v of ['Read(**/.env)', 'Read(**/.env.local)', 'Edit(/.claude/kit/**)', 'mcp__*__call_api', 'mcp__*__push_files', 'PowerShell', 'mcp__*__github_create*']) assert.ok(s.permissions.deny.includes(v), v);
  for (const v of ['Read(**/.env.*)', 'Read(!**/.env.example)', 'mcp__*__execute_sql', 'mcp__*__*delete*', 'mcp__*__github_*']) assert.ok(!s.permissions.deny.includes(v), `${v}: v7.5 dropped it`);
  assert.ok(l.sandbox.filesystem.denyWrite.includes('./.claude/hooks'));
  assert.ok(s.permissions.allow.includes('Bash(supabase start)'));
  assert.equal(s.worktree.baseRef, 'head');
  assert.equal(l.sandbox.failIfUnavailable, true);
  assert.ok(l.sandbox.excludedCommands.includes('git pull --ff-only'));
  assert.ok(l.sandbox.filesystem.denyRead.includes('~/.config/project-setup-kit'));
  assert.ok(l.sandbox.filesystem.denyRead.includes('~/.ssh'));
  repo.cleanup();
});

test('update --dry-run lists the changes and writes nothing', () => {
  const repo = v69Repo();
  const before = snapshot(repo.dir);
  const r = repo.tool('update', ['--dry-run']);
  assert.equal(r.rc, 0);
  assert.match(r.stdout, /REMOVED +scripts\/check\.mjs/);
  assert.match(r.stdout, /MIGRATED .*budget/);
  assert.deepEqual(snapshot(repo.dir), before);
  repo.cleanup();
});

test('update: refuses a repo with no kit, a kit older than v6.0, and a newer kit', () => {
  const none = makeRepo({ install: false });
  let r = none.tool('update');
  assert.equal(r.rc, 2);
  assert.match(r.stderr, /no kit in .*install it first/);
  none.cleanup();
  const old = makeRepo({ install: false, files: { 'scripts/check.mjs': '//\n', '.claude/kit.json': '{"swarm": false}\n' } });
  r = old.tool('update');
  assert.equal(r.rc, 2);
  assert.match(r.stderr, /older than v6\.0.*Reinstall/);
  assert.ok(old.exists('scripts/check.mjs'));
  old.cleanup();
  const newer = makeRepo();
  newer.write('.claude/kit.json', '{"version": "99.0"}\n');
  r = newer.tool('update');
  assert.equal(r.rc, 2);
  assert.match(r.stderr, /newer than this kit/);
  newer.cleanup();
});

test('migration: CLAUDE.md kit sections leave once the kit ships .claude/rules/kit.md; Kim\'s sections stay', () => {
  const files = { 'CLAUDE.md': '# App\n\n## Stack\nmine\n\n## Safety (the guard and the git hooks enforce the rest)\n- kit\n\n## Git (Kim is the only author on GitHub)\n- kit\n\n## Git hooks I added\n- mine too\n\n## Learned rules\n- rule\n\n## Agent skills\nx\n' };
  const said = [];
  const io = { exists: r => r in files, read: r => files[r], write: (r, t) => { files[r] = t; }, trash: () => {}, say: (a, b) => said.push(`${a} ${b}`), cfg: {}, defaults: {}, list: () => [], kitHas: r => r === '.claude/rules/kit.md' };
  const m = MIGRATIONS.find(x => x.id === 'claude-md-kit-sections');
  m.run(io);
  // "- kit" is no v6 template line, so it counts as Kim's own and stays under its old heading.
  assert.equal(files['CLAUDE.md'], '# App\n\n## Stack\nmine\n\n## Git hooks I added\n- mine too\n\n## Learned rules\n- rule\n\n## Agent skills\nx\n\n## Kept from the old kit sections\n<!-- your own lines; the kit\'s rules are now in .claude/rules/kit.md -->\n### Safety\n- kit\n### Git\n- kit\n');
  assert.match(files['docs/agents/claude-md-v6-sections.md'], /## Safety[\s\S]*## Git \(Kim/, 'the old text is kept in a tracked file');
  assert.match(said[0], /2 kit section/);
  const after = files['CLAUDE.md'];
  m.run(io);
  assert.equal(files['CLAUDE.md'], after);
  assert.equal(said.length, 1);
});

const v6Template = (sha = 'v6.9') => spawnSync('git', ['show', `${sha}:templates/CLAUDE.md`], { cwd: KIT_REPO, encoding: 'utf8' });

test('migration: Kim\'s own lines inside old kit sections stay in CLAUDE.md; the kit\'s template lines leave', t => {
  if (v6Template().status !== 0) return t.skip('tag v6.9 is not in this clone');
  // A CLAUDE.md as v6.9 setup wrote it, with Kim's lines added in two kit sections and one of his own sections.
  const tpl = v6Template().stdout.split('\n');
  const at = h => tpl.findIndex(l => l.startsWith(h)) + 1;
  tpl.splice(at('## Safety'), 0, '- KIM-SAFETY: never touch the beneficiaries table in prod.');
  tpl.splice(at('## Git'), 0, '- KIM-GIT: tag releases as vYYYY.MM.');
  const files = { 'CLAUDE.md': tpl.join('\n') };
  const io = { exists: r => r in files, read: r => files[r], write: (r, x) => { files[r] = x; }, trash: () => {}, say: () => {}, cfg: {}, defaults: {}, list: () => [], kitHas: () => true };
  MIGRATIONS.find(x => x.id === 'claude-md-kit-sections').run(io);
  const md = files['CLAUDE.md'];
  assert.doesNotMatch(md, /^## (Safety|Git|Router|How we work)/m, 'kit sections gone');
  assert.match(md, /## Kept from the old kit sections\n[\s\S]*### Safety\n- KIM-SAFETY: never touch the beneficiaries table in prod\.\n[\s\S]*### Git\n- KIM-GIT: tag releases as vYYYY\.MM\./);
  assert.equal((md.split('## Kept from the old kit sections')[1].match(/^- /gm) || []).length, 2, 'no template line counted as Kim\'s');
});

test('migration: V6_LINES holds every line the v6.0-v6.9 templates had in the kit sections', t => {
  if (v6Template().status !== 0) return t.skip('tag v6.9 is not in this clone');
  const shas = spawnSync('git', ['log', '--format=%H', 'v6.9', '--', 'templates/CLAUDE.md'], { cwd: KIT_REPO, encoding: 'utf8' }).stdout.trim().split('\n');
  let n = 0;
  for (const sha of shas) {
    let inKit = false;
    for (const l of v6Template(sha).stdout.split('\n')) {
      if (/^#{1,2} /.test(l)) { inKit = KIT_SECTION.test(l); continue; }
      if (inKit && l.trim()) { n++; assert.ok(V6_LINES.has(lineHash(l)), `${sha.slice(0, 7)}: ${l.slice(0, 80)}`); }
    }
  }
  assert.ok(n > 100);
});

test('migration: stale v6 commands in CLAUDE.md and .claude/memory become CLI commands; the ratchet goes', () => {
  const files = { 'CLAUDE.md': '# App\ndev: npm run dev · all checks: node scripts/check.mjs · e2e: node scripts/check.mjs --e2e · ratchet (report only): node scripts/quality-ratchet.mjs --check --why\n- Run node scripts/quality-ratchet.mjs weekly.\n- mine: node scripts/seed.mjs\n',
    '.claude/memory/notes.md': 'Delete with `node scripts/trash.mjs x`.\n' };
  const said = [];
  const io = { exists: r => r in files, read: r => files[r], write: (r, x) => { files[r] = x; }, trash: () => {}, say: (a, b) => said.push(`${a} ${b}`), list: d => (d === '.claude/memory' ? ['notes.md'] : []) };
  const m = MIGRATIONS.find(x => x.id === 'claude-md-commands');
  m.run(io);
  assert.equal(files['CLAUDE.md'], '# App\ndev: npm run dev · all checks: node .claude/kit/kit.mjs check · e2e: node .claude/kit/kit.mjs check --e2e\n- mine: node scripts/seed.mjs\n');
  assert.equal(files['.claude/memory/notes.md'], 'Delete with `node .claude/kit/kit.mjs trash x`.\n');
  assert.equal(said.length, 2);
  m.run(io);
  assert.equal(said.length, 2, 'a second run finds nothing');
});

test('migration: a budget with 7.0-dev keys keeps only the keys v7 knows, and only non-default values', () => {
  const defaults = JSON.parse(readFileSync(join(KIT_REPO, 'kit/.claude/kit/defaults.json'), 'utf8'));
  const cfg = { budget: { normalAt5h: 80, smallBatch: 3, stopAt5h: 85, freshMinutes: 10, stopAt7d: 97, resumeAfterMin: defaults.budget.resumeAfterMin } };
  const said = [];
  const m = MIGRATIONS.find(x => x.id === 'budget');
  m.run({ cfg, defaults, say: (a, b) => said.push(`${a} ${b}`) });
  assert.deepEqual(cfg.budget, { stopAt7d: 97 });
  assert.equal(said.length, 1);
  assert.match(said[0], /kept stopAt7d; dropped normalAt5h, smallBatch, stopAt5h, freshMinutes \(the 5-hour guard is gone/, 'says what was dropped, never "all defaults"');
  m.run({ cfg, defaults, say: (a, b) => said.push(`${a} ${b}`) }); // already v7 keys: nothing to do
  assert.equal(said.length, 1);
});

test('update on a v7 repo: files the installed manifest lists but the kit dropped leave; Kim\'s own scripts/ names stay', () => {
  const repo = makeRepo({ files: { 'package.json': '{"name":"app","scripts":{"report":"node scripts/report.mjs"}}\n', 'scripts/report.mjs': '// Kim\'s own\n' } });
  const m = json(repo, '.claude/kit/manifest.json');
  m.files['.claude/skills/old-skill/SKILL.md'] = 'x';
  repo.write('.claude/kit/manifest.json', JSON.stringify(m)); // as an older v7 left it
  repo.write('.claude/skills/old-skill/SKILL.md', 'old\n');
  repo.write('.githooks/pre-push', `${repo.read('.githooks/pre-push')}node .claude/kit/kit.mjs check --e2e\nnode scripts/report.mjs\n`);
  const r = repo.tool('update', ['--no-sandbox']);
  assert.equal(r.rc, 0, r.out);
  assert.match(r.stdout, /REMOVED +\.claude\/skills\/old-skill\/SKILL\.md/);
  assert.equal(repo.exists('.claude/skills/old-skill'), false);
  assert.ok(repo.exists('scripts/report.mjs'));
  assert.equal(json(repo, 'package.json').scripts.report, 'node scripts/report.mjs');
  assert.match(repo.read('.githooks/pre-push'), /node \.claude\/kit\/kit\.mjs check --e2e\nnode scripts\/report\.mjs\n$/);
  repo.cleanup();
});

test('tools/kit.mjs --help prints usage on stdout and exits 0; an unknown command exits 2', () => {
  for (const h of ['--help', '-h', 'help']) {
    const r = spawnSync(process.execPath, [join(KIT_REPO, 'tools/kit.mjs'), h], { encoding: 'utf8' });
    assert.equal(r.status, 0, h);
    assert.match(r.stdout, /^usage: node <KIT>\/tools\/kit\.mjs <install\|update\|doctor>/);
  }
  assert.equal(spawnSync(process.execPath, [join(KIT_REPO, 'tools/kit.mjs'), 'nope'], { encoding: 'utf8' }).status, 2);
});

test('adding a stack: the stacks.mjs header names every other file a stack touches, and no doc says it is one table row', () => {
  const head = readFileSync(join(KIT_REPO, 'kit/.claude/kit/stacks.mjs'), 'utf8').split('\nimport')[0];
  const named = [...head.matchAll(/\b((?:merge\/|cmd\/|hooks\/|rules\/)?[\w-]+(?:\.[\w-]+)*\.(?:mjs|json|yml|md))\b/g)].map(m => m[1]);
  for (const f of ['cmd/deps.mjs', 'kit.schema.json', 'hooks/session.mjs', 'merge/settings.json', 'merge/settings.local.json', 'merge/ci.yml', 'danger.mjs', 'hooks/guard.mjs'])
    assert.ok(named.includes(f), `header names ${f}`);
  const where = f => (f.startsWith('merge/') ? join(KIT_REPO, f) : /^(hooks|rules)\//.test(f) ? join(KIT_REPO, 'kit/.claude', f) : join(KIT_REPO, 'kit/.claude/kit', f));
  for (const f of named.filter(n => !n.includes('<'))) assert.ok(existsSync(where(f)), `${f} exists`);
  for (const f of ['CHANGELOG.md', 'README.md', 'kit/.claude/kit/GUIDE.md']) assert.doesNotMatch(readFileSync(join(KIT_REPO, f), 'utf8'), /stack is one (table )?(row|entry)/i, f);
});
