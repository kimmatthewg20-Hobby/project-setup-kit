// Official toolchain installers (project-setup v6.2). The guard blocks `curl ... | sh` (a downloaded script runs unseen);
// the few tools whose official install IS such a script are installed here instead, from a fixed list of URLs.
//   node .claude/kit/kit.mjs install-tool <tool>    install one: rustup, uv, bun, deno (Windows: through winget)
//   node .claude/kit/kit.mjs install-tool --list    the list
// Everything else installs with the package manager: brew install <formula> (Homebrew core only), npm i -g, cargo install,
// pipx install, uv tool install, go install, apt-get install (cloud), winget install (Windows), npx playwright install.
import { mkdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { exit } from '../lib.mjs';

export async function main(argv) {

  const TOOLS = {
    rustup: { url: 'https://sh.rustup.rs', shell: 'sh', args: ['-s', '--', '-y', '--profile', 'minimal', '-c', 'clippy,rustfmt'], winget: 'Rustlang.Rustup', then: 'open a new terminal (or `. ~/.cargo/env`) so cargo is on PATH' },
    uv: { url: 'https://astral.sh/uv/install.sh', shell: 'sh', args: [], winget: 'astral-sh.uv', then: 'uv is in ~/.local/bin' },
    bun: { url: 'https://bun.sh/install', shell: 'bash', args: [], winget: 'Oven-sh.Bun', then: 'bun is in ~/.bun/bin' },
    deno: { url: 'https://deno.land/install.sh', shell: 'sh', args: ['-s', '--', '-y'], winget: 'DenoLand.Deno', then: 'deno is in ~/.deno/bin' },
  };
  const [name] = argv;
  if (!name || name === '--list') {
    console.log(Object.entries(TOOLS).map(([k, t]) => `${k.padEnd(7)} ${t.url} (Windows: winget ${t.winget})`).join('\n'));
    exit(name ? 0 : 2);
  }
  const t = TOOLS[name];
  if (!t) {
    console.log(`install-tool: "${name}" is not on the list (${Object.keys(TOOLS).join(', ')}). Use its package manager (brew install, npm i -g, cargo install, pipx install ...), or Kim adds it to this script in the kit.`);
    exit(2);
  }
  const run = (cmd, args) => spawnSync(cmd, args, { stdio: 'inherit' }).status ?? 1;
  if (process.platform === 'win32') exit(run('winget', ['install', '--id', t.winget, '-e', '--accept-source-agreements', '--accept-package-agreements']));

  mkdirSync('.trash/tmp', { recursive: true });
  const file = join('.trash/tmp', `${name}-install.sh`);
  const dl = spawnSync('curl', ['--proto', '=https', '--tlsv1.2', '-sSfL', '--max-time', '120', t.url], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  if (dl.status !== 0 || !dl.stdout.startsWith('#!')) {
    console.log(`install-tool: download of ${t.url} failed${dl.stderr ? `: ${dl.stderr.trim()}` : ''}. On the Mac the sandbox allows its host (settings.local.json); in the cloud the environment's network rules must allow it.`);
    exit(1);
  }
  writeFileSync(file, dl.stdout);
  console.log(`install-tool: running the official ${name} installer (${t.url}, saved at ${file})`);
  const code = run(t.shell, [file, ...t.args]);
  console.log(code === 0 ? `install-tool: ${name} installed; ${t.then}.` : `install-tool: the ${name} installer exited ${code}.`);
  exit(code);
  return 0;
}
