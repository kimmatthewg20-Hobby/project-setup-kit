#!/usr/bin/env node
// The kit's one CLI in an app repo, run from the repo root:  node .claude/kit/kit.mjs <command> [args]   (<command> --help: usage)
// Each command is a module in cmd/ that exports `main(argv)` and returns its exit code. Exit 2 = could not run.
import { readFileSync } from 'node:fs';
import { Exit, repoRoot } from './lib.mjs';

export const COMMANDS = {
  check: 'format, lint, typecheck, tests, build, learned checks, floor (report only)',
  floor: 'floor guard: refuse a change that lowers the bar (commit-msg)',
  secrets: 'secret scan of the staged files (pre-commit)',
  identity: 'Kim is the only author; strip AI lines (commit-msg, CI --range)',
  deps: 'dependency safety check (<eco> <name>..., --staged, --list)',
  data: 'Supabase/Neon/Postgres safety: RLS, client secrets, MCP read-only (--staged)',
  learned: 'learned checks (run, --add, --list)',
  mutate: 'mutation testing on the changed lines',
  run: '/deliver ticket state: start, next, red, green, fail, done, blocked, resume, log',
  swarm: 'swarm worktrees and checkpoints',
  report: 'daily report',
  trash: 'delete to .trash/ instead of rm',
  'push-gate': 'pre-push lock: "I authorize" and Kim-only commits',
  'install-tool': 'official toolchain installers (rustup, uv, bun, deno)',
  doctor: 'is the kit set up right? PASS / FIX lines with the command to run',
  smoke: 'do the hooks run on this machine? (guard, Stop, status line through run.sh)',
  marks: 'build marks: init, key, stamp, sign, verify, find (who owns it, where a copy came from)',
  decide: 'the decision log: one line per choice made without Kim (--list to read it)',
  health: 'after a deploy: is the live app up and the new build? (CI rolls back on exit 1)',
  db: 'database work stays local: status, rehearse (local Supabase), pglite (no Docker)',
  'guard-stats': 'which guard rules fire: blocks, repeats, one-gate allows, rules never fired',
  bug: 'kit failure report: something the kit promises did not work (draft in .trash/tmp/kit-bug.md; --list)',
};

// A command's usage is the comment block at the top of its module.
const usage = name => readFileSync(new URL(`./cmd/${name}.mjs`, import.meta.url), 'utf8')
  .split('\n').filter((l, i, a) => a.slice(0, i + 1).every(x => x.startsWith('//'))).map(l => l.replace(/^\/\/ ?/, '')).join('\n');

export async function dispatch([name, ...args]) {
  if (!name || name === '--help' || name === 'help') {
    console.log(`usage: node .claude/kit/kit.mjs <command> [args]   (<command> --help: usage)\n${Object.entries(COMMANDS).map(([k, v]) => `  ${k.padEnd(13)} ${v}`).join('\n')}`);
    return name ? 0 : 2;
  }
  if (!Object.hasOwn(COMMANDS, name)) { console.error(`kit: unknown command "${name}" (see: node .claude/kit/kit.mjs help)`); return 2; }
  if (args[0] === '--help' || args[0] === '-h') { console.log(usage(name)); return 0; }
  try {
    return (await (await import(`./cmd/${name}.mjs`)).main(args)) ?? 0;
  } catch (e) {
    if (e instanceof Exit) return e.code;
    console.error(`kit ${name}: ${e && e.stack ? e.stack : e}`);
    try { // a crash is the kit failing, not the app: report it (never on top of the crash)
      (await import('./cmd/bug.mjs')).autoReport(repoRoot(), { area: 'kit-cli', title: `kit ${name} crashed`, command: `node .claude/kit/kit.mjs ${[name, ...args].join(' ')}`,
        expected: `node .claude/kit/kit.mjs ${name} runs to its end (exit 0, 1 or a clear exit 2 message)`, actual: 'it threw an error the command does not handle', error: String(e && e.stack ? e.stack : e) });
    } catch {}
    return 2;
  }
}

const code = await dispatch(process.argv.slice(2));
process.exitCode = code;
setTimeout(() => process.exit(code), 1000).unref(); // a stray handle never keeps a git hook waiting
