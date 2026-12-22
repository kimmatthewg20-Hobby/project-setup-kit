#!/usr/bin/env node
// The kit's one CLI in an app repo, run from the repo root:  node .claude/kit/kit.mjs <command> [args]
// Each command is a module in cmd/ that exports `main(argv)` and returns its exit code. Exit 2 = could not run.
import { Exit } from './lib.mjs';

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
};
const PLANNED = ['smoke'];

export async function dispatch([name, ...args]) {
  if (!name || name === '--help' || name === 'help') {
    console.log(`usage: node .claude/kit/kit.mjs <command> [args]\n${Object.entries(COMMANDS).map(([k, v]) => `  ${k.padEnd(13)} ${v}`).join('\n')}`);
    return name ? 0 : 2;
  }
  if (PLANNED.includes(name)) { console.log(`kit: ${name} is not built yet`); return 2; }
  if (!Object.hasOwn(COMMANDS, name)) { console.error(`kit: unknown command "${name}" (see: node .claude/kit/kit.mjs help)`); return 2; }
  try {
    const mod = await import(`./cmd/${name}.mjs`);
    return (await mod.main(args)) ?? 0;
  } catch (e) {
    if (e instanceof Exit) return e.code;
    console.error(`kit ${name}: ${e && e.stack ? e.stack : e}`);
    return 2;
  }
}

const code = await dispatch(process.argv.slice(2));
process.exitCode = code;
setTimeout(() => process.exit(code), 1000).unref(); // a stray handle never keeps a git hook waiting
