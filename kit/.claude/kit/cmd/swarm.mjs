// Swarm worktrees and checkpoints. /deliver builds up to maxAgents tickets at once, each worker in its own git worktree;
// settings.json sets worktree.baseRef "head", so a worktree starts from the main folder's HEAD (unpushed tickets included).
//   swarm prep                      in a worker's worktree: link node_modules from the main folder (no second install);
//                                   refuses a worktree that does not contain the main folder's HEAD
//   swarm collect <worktree> [--check <file>]...
//                                   in the main folder: copy the worker's changes (committed or not) in as unstaged edits,
//                                   keep each --check file as /deliver wrote it, then remove the worktree. A patch that does
//                                   not apply changes nothing: it is kept in .trash/swarm/ with the worktree (build it alone)
//   swarm checkpoint <label> [--dir <worktree>]
//                                   save every change as refs/kit/wip/<label> (off every branch; files, index, HEAD untouched)
//   swarm checkpoints | checkpoint-drop <label> | list | drop <worktree>
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, symlinkSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { join, resolve, basename } from 'node:path';
import { exit, git as runGit, parseArgs } from '../lib.mjs';

const NO_NODE_MODULES = [':(exclude,glob)**/node_modules', ':(exclude)node_modules'];
const git = (args, cwd = '.') => runGit(args, { cwd, throws: true });
export const cleanLabel = l => String(l || '').replace(/[^A-Za-z0-9._-]/g, '-');

// Saves every change (tracked and untracked; ignored files and node_modules left out) as a commit on refs/kit/wip/<label>,
// through a temporary index. Returns { code, sha, ref, msg }; sha is null when there was nothing to save.
export function checkpoint(label, cwd = '.') {
  label = cleanLabel(label);
  if (!label || label.startsWith('-')) return { code: 2, msg: 'usage: swarm checkpoint <label> [--dir <worktree>]' };
  const ref = `refs/kit/wip/${label}`;
  const tmp = join(tmpdir(), `kit-wip-${process.pid}-${Date.now()}.index`);
  try {
    const idx = resolve(cwd, git(['rev-parse', '--git-path', 'index'], cwd).trim());
    if (existsSync(idx)) copyFileSync(idx, tmp);
    const gi = args => runGit(args, { cwd, env: { ...process.env, GIT_INDEX_FILE: tmp }, throws: true });
    gi(['add', '-A', '--', '.', ...NO_NODE_MODULES]);
    const tree = gi(['write-tree']).trim(), head = git(['rev-parse', 'HEAD'], cwd).trim();
    if (tree === git(['rev-parse', 'HEAD^{tree}'], cwd).trim()) return { code: 0, sha: null, ref, msg: `checkpoint ${label}: nothing to save (no changes since the last commit)` };
    const sha = gi(['commit-tree', tree, '-p', head, '-m', `wip ${label}`]).trim();
    git(['update-ref', ref, sha], cwd);
    return { code: 0, sha, ref, msg: `checkpoint ${label} saved (${sha.slice(0, 7)}). See it: git diff HEAD ${ref} · take a file back: git checkout ${ref} -- <file>` };
  } catch (e) {
    return { code: 1, msg: `checkpoint ${label} failed: ${String(e.stderr || e.message).trim().split('\n')[0]}` };
  } finally { rmSync(tmp, { force: true }); }
}

const worktrees = () => git(['worktree', 'list', '--porcelain']).split('\n\n').filter(Boolean).map(b => ({
  path: (b.match(/^worktree (.+)$/m) || [])[1], branch: ((b.match(/^branch (.+)$/m) || [])[1] || '').replace(/^refs\/heads\//, ''),
}));

// Removes a worker worktree and its branch. Claude Code locks the worktrees it makes, so unlock first. Returns an error
// line when git refused or the worktree is still there, else ''.
function remove(w) {
  spawnSync('git', ['worktree', 'unlock', w.path], { stdio: 'ignore' });
  const r = spawnSync('git', ['worktree', 'remove', '--force', w.path], { encoding: 'utf8' });
  const still = worktrees().some(x => resolve(x.path) === resolve(w.path));
  if (r.status !== 0 || still) return `FAILED to remove ${w.path}: ${String(r.stderr || '').trim().split('\n')[0] || 'still listed by git worktree list'}`;
  if (w.branch && !/^(main|master)$/.test(w.branch)) spawnSync('git', ['branch', '-D', w.branch], { stdio: 'ignore' });
  return '';
}

export async function main(argv) {
  const [cmd, ...rest] = argv;
  const opts = parseArgs(rest, { values: ['--dir'], multi: ['--check'] });
  const stop = (msg, code = 1) => { console.log(`swarm: ${msg}`); exit(code); };

  if (cmd === 'prep') {
    const main = worktrees()[0].path, here = git(['rev-parse', '--show-toplevel']).trim();
    if (resolve(main) === resolve(here)) stop('prep runs inside a worker worktree, not the main folder');
    const mainHead = git(['rev-parse', 'HEAD'], main).trim();
    if (spawnSync('git', ['merge-base', '--is-ancestor', mainHead, 'HEAD'], { stdio: 'ignore' }).status !== 0)
      stop(`this worktree does not contain the main folder's HEAD (${mainHead.slice(0, 7)}), so it lacks the run's earlier tickets. Settings need "worktree": {"baseRef": "head"}. Report BLOCKED.`);
    let linked = 0;
    const walk = (rel, depth) => {
      const src = join(main, rel);
      if (existsSync(join(src, 'node_modules')) && existsSync(join(here, rel)) && !existsSync(join(here, rel, 'node_modules'))) {
        symlinkSync(join(src, 'node_modules'), join(here, rel, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
        linked++;
      }
      if (depth >= 3) return;
      for (const d of readdirSync(src, { withFileTypes: true }))
        if (d.isDirectory() && !/^(node_modules|\.git|\.claude|\.trash|\.next|dist|build|coverage)$/.test(d.name) && !d.name.startsWith('.'))
          walk(join(rel, d.name), depth + 1);
    };
    walk('.', 0);
    stop(`prep done (${linked} node_modules linked from the main folder). Run typecheck and your own unit tests only.`, 0);
  }

  if (cmd === 'checkpoint') {
    const r = checkpoint(rest[0], opts.values['--dir'] || '.');
    stop(r.msg, r.code);
  }
  if (cmd === 'checkpoints') {
    const out = git(['for-each-ref', 'refs/kit/wip', '--format=%(refname:lstrip=3)  %(objectname:short)  %(committerdate:relative)']).trim();
    console.log(out || 'swarm: no checkpoints');
    exit(0);
  }
  if (cmd === 'checkpoint-drop') {
    const label = cleanLabel(rest[0]);
    if (!label || label.startsWith('-')) stop('usage: swarm checkpoint-drop <label>', 2);
    spawnSync('git', ['update-ref', '-d', `refs/kit/wip/${label}`], { stdio: 'ignore' });
    stop(`checkpoint ${label} dropped`, 0);
  }
  if (cmd === 'list') {
    const extra = worktrees().slice(1);
    console.log(extra.length ? extra.map(w => `${w.path}  (${w.branch || 'detached'})`).join('\n') : 'swarm: no worker worktrees');
    exit(0);
  }

  const find = p => {
    const w = worktrees().slice(1).find(x => resolve(x.path) === resolve(p || ''));
    if (!w) stop(`${p || '(none)'} is not a worker worktree of this repo. See: node .claude/kit/kit.mjs swarm list`);
    return w;
  };

  if (cmd === 'drop') {
    const w = find(rest[0]), err = remove(w);
    stop(err || `dropped ${w.path}`, err ? 1 : 0);
  }

  if (cmd === 'collect') {
    const w = find(rest[0]), checks = opts.values['--check'] || [];
    const base = git(['merge-base', 'HEAD', git(['rev-parse', 'HEAD'], w.path).trim()]).trim();
    git(['add', '-A', '--', '.', ...NO_NODE_MODULES], w.path);
    const changed = git(['diff', '--cached', '--name-only', base, '--', '.', ...NO_NODE_MODULES], w.path).split('\n').filter(Boolean);
    const notes = [];
    for (const c of checks) {
      const mine = existsSync(c) ? readFileSync(c) : null, theirs = existsSync(join(w.path, c)) ? readFileSync(join(w.path, c)) : null;
      if (theirs && mine && !mine.equals(theirs)) notes.push(`NOTE the worker changed its copy of ${c} (yours is kept): review why`);
    }
    const keep = changed.filter(f => !checks.includes(f));
    if (keep.length) {
      const file = join('.trash/swarm', `${basename(w.path)}.patch`);
      mkdirSync('.trash/swarm', { recursive: true });
      writeFileSync(file, git(['diff', '--cached', '--binary', base, '--', ...keep], w.path));
      const ok = spawnSync('git', ['apply', '--check', file], { encoding: 'utf8' });
      if (ok.status !== 0) stop(`CONFLICT: ${basename(w.path)} does not apply on the main folder (nothing changed). Patch kept at ${file}, worktree kept. Build this ticket again alone.\n${String(ok.stderr).trim().split('\n').slice(0, 8).join('\n')}`);
      git(['apply', file]);
    }
    const err = remove(w);
    console.log(`swarm: ${keep.length ? `brought home ${keep.length} file(s) from ${basename(w.path)}: ${keep.join(', ')}` : `nothing to bring home from ${basename(w.path)}`}`);
    for (const n of notes) console.log(`swarm: ${n}`);
    if (err) stop(`${err}. The changes are home; drop the worktree again before the next batch.`);
    exit(0);
  }

  stop('usage: node .claude/kit/kit.mjs swarm prep | collect <worktree> [--check <file>]... | checkpoint <label> [--dir <worktree>] | checkpoints | checkpoint-drop <label> | list | drop <worktree>', 2);
  return 0;
}
