// Swarm (project-setup v6.7). /deliver builds up to 5 tickets at once, each worker in its own git worktree.
//   node .claude/kit/kit.mjs swarm prep                       run by a worker inside its worktree: links node_modules from the
//                                                      main folder (no second install), so typecheck and unit tests run
//   node .claude/kit/kit.mjs swarm collect <worktree> [--check <file>]...
//                                                      run by /deliver in the main folder: copies the worker's changes
//                                                      (committed or not) into the main folder as unstaged edits, leaves each
//                                                      --check file as /deliver wrote it, then removes the worktree and its branch.
//                                                      A patch that does not apply cleanly changes nothing: it is saved to
//                                                      .trash/swarm/ and the worktree is kept, so /deliver rebuilds that ticket alone.
//   node .claude/kit/kit.mjs swarm usage                      usage guard, run before each batch: reads the plan usage the status line
//                                                      saved (.claude/state/usage.json) and prints the batch size to use:
//                                                      "batch 1" (normal) when the 5-hour use is at 80%+ or the weekly at 90%+,
//                                                      2 from 60% (thresholds: .claude/kit.json "usageGuard"), else maxAgents.
//                                                      No fresh numbers: maxAgents in the CLI (its status line sends them
//                                                      soon), the small batch anywhere else (desktop app, IDE, cloud:
//                                                      .claude/state/surface.json, written by session.js)
//   node .claude/kit/kit.mjs swarm budget                     until-done runs, before each ticket or batch: "budget: go" or
//                                                      "budget: stop" when the 5-hour use is at 85%+ or the weekly at 90%+
//                                                      (.claude/kit.json "untilDone": {"stopAt5h", "stopAt7d"}), or when the
//                                                      next ticket would pass the limit (the biggest rise between checks in
//                                                      .claude/state/budget.json), with the reset time. A second line gives
//                                                      the one-shot CronCreate schedule: "resume-at:" on stop (the weekly
//                                                      reset when the weekly limit binds), "safety-net:" on go (5 minutes
//                                                      after the 5-hour reset; "safety-net-weekly:" too from 75% weekly), or
//                                                      "hourly" when no reset time is known. Stale numbers in the CLI: stop
//                                                      and check again in 30 min; no status line here: go (hourly net).
//   node .claude/kit/kit.mjs swarm checkpoint <label> [--dir <worktree>]
//                                                      save every change as refs/kit/wip/<label> (off every branch; files,
//                                                      index and HEAD untouched, never pushed)
//   node .claude/kit/kit.mjs swarm checkpoints                list them · checkpoint-drop <label>: delete one
//   node .claude/kit/kit.mjs swarm list                       worktrees left over (after a crash)
//   node .claude/kit/kit.mjs swarm drop <worktree>            remove one without collecting it
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, symlinkSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { join, resolve, basename } from 'node:path';
import { exit } from '../lib.mjs';

export async function main(argv) {

  const [cmd, ...rest] = argv;
  const git = (args, cwd = '.') => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  const stop = (msg, code = 1) => { console.log(`swarm: ${msg}`); exit(code); };
  const worktrees = () => git(['worktree', 'list', '--porcelain']).split('\n\n').filter(Boolean).map(b => ({
    path: (b.match(/^worktree (.+)$/m) || [])[1], branch: ((b.match(/^branch (.+)$/m) || [])[1] || '').replace(/^refs\/heads\//, ''),
  }));
  const mainPath = () => worktrees()[0].path;
  const NO_NODE_MODULES = [':(exclude,glob)**/node_modules', ':(exclude)node_modules'];

  if (cmd === 'prep') {
    const main = mainPath(), here = git(['rev-parse', '--show-toplevel']).trim();
    if (resolve(main) === resolve(here)) stop('prep runs inside a worker worktree, not the main folder');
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
    console.log(`swarm: prep done (${linked} node_modules linked from the main folder). Run typecheck and your own unit tests only.`);
    exit(0);
  }

  if (cmd === 'usage') {
    const readJson = f => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return {}; } };
    const kit = readJson('.claude/kit.json');
    const max = Math.min(Math.max(Number(kit.maxAgents) || 5, 1), 5);
    const g = { normalAt5h: 80, normalAt7d: 90, smallAt5h: 60, smallBatch: 2, ...(kit.usageGuard || {}) };
    const u = readJson('.claude/state/usage.json');
    if (!(typeof u.at === 'number' && Date.now() - u.at < 15 * 60 * 1000)) {
      const surface = readJson('.claude/state/surface.json').surface || 'unknown';
      const batch = surface === 'cli' ? max : Math.min(g.smallBatch, max);
      stop(`usage unknown (no status line numbers from the last 15 minutes; app: ${surface}) -> batch ${batch}${surface === 'cli' ? '' : ' (no status line here, so small batches)'}. A worker that stops on a usage limit switches the rest of this run to normal.`, 0);
    }
    const five = u.fiveHour ?? 0, week = u.sevenDay ?? 0, seen = `5h ${u.fiveHour ?? '?'}% · 7d ${u.sevenDay ?? '?'}%`;
    if (five >= g.normalAt5h || week >= g.normalAt7d) stop(`usage ${seen} -> batch 1 (normal: one ticket at a time until usage drops)`, 0);
    if (five >= g.smallAt5h) stop(`usage ${seen} -> batch ${Math.min(g.smallBatch, max)}`, 0);
    stop(`usage ${seen} -> batch ${max}`, 0);
  }

  if (cmd === 'budget') {
    const readJson = f => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return {}; } };
    const g = { stopAt5h: 85, stopAt7d: 90, weeklyNetAt: 75, ...(readJson('.claude/kit.json').untilDone || {}) };
    const u = readJson('.claude/state/usage.json'), now = Date.now();
    const surface = readJson('.claude/state/surface.json').surface || 'unknown';
    const ms = r => { const t = typeof r === 'number' ? (r < 1e12 ? r * 1000 : r) : Date.parse(r); return isFinite(t) ? t : NaN; }; // epoch s, epoch ms or ISO
    const pad = n => String(n).padStart(2, '0');
    const clock = t => { const d = new Date(t); return `${d.toDateString() === new Date(now).toDateString() ? '' : `${d.toDateString().slice(0, 10)} `}${pad(d.getHours())}:${pad(d.getMinutes())}`; };
    const when = t => { if (!isFinite(t)) return 'reset time unknown'; const m = Math.max(0, Math.round((t - now) / 60000));
      return `resets ${clock(t)} (in ${m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`})`; };
    // A one-shot CronCreate schedule (local time, what CronCreate reads): 5 minutes after t, never on :00 or :30 (one-shots
    // there can fire up to 90 s early, before the reset).
    const cronAt = t => { const d = new Date(Math.ceil((t + 5 * 60000) / 60000) * 60000); if (d.getMinutes() % 30 === 0) d.setMinutes(d.getMinutes() + 2);
      return `${d.getMinutes()} ${d.getHours()} ${d.getDate()} ${d.getMonth() + 1} * (${clock(d.getTime())}, one-shot)`; };
    const say = (...lines) => { for (const l of lines) console.log(`swarm: ${l}`); exit(0); };
    if (!(typeof u.at === 'number' && now - u.at < 15 * 60 * 1000)) {
      // The status line ran in this app before and went quiet: do not build blind. Its next run (any reply, or refreshInterval)
      // makes the numbers fresh, so check again in about half an hour.
      if (surface === 'cli' && typeof u.at === 'number')
        say(`budget: stop (usage unknown: the status line's numbers are ${Math.round((now - u.at) / 60000)} min old). Check again in 30 min.`, `resume-at: ${cronAt(now + 25 * 60000)}`);
      // No status line here (desktop app, IDE, cloud) or a plan that sends no numbers: nothing to go by.
      say('budget: go (usage unknown: no status line numbers here). A hard usage-limit stop is picked up by the hourly safety net.', 'safety-net: hourly');
    }
    const five = u.fiveHour, week = u.sevenDay, seen = `5h ${five ?? '?'}% · 7d ${week ?? '?'}%`;
    const r5 = ms(u.fiveHourResets), r7 = ms(u.sevenDayResets);
    // What one ticket costs: the rise between two budget checks in the same window, the biggest of the last 5.
    const b = readJson('.claude/state/budget.json'), last = b.last || {};
    const steps5 = Array.isArray(b.steps5h) ? b.steps5h : [], steps7 = Array.isArray(b.steps7d) ? b.steps7d : [];
    if (typeof five === 'number' && typeof last.five === 'number' && last.r5 === u.fiveHourResets && five >= last.five) steps5.push(five - last.five);
    if (typeof week === 'number' && typeof last.week === 'number' && last.r7 === u.sevenDayResets && week >= last.week) steps7.push(week - last.week);
    const s5 = steps5.slice(-5), s7 = steps7.slice(-5), next5 = Math.max(0, ...s5), next7 = Math.max(0, ...s7);
    try { writeFileSync('.claude/state/budget.json', JSON.stringify({ last: { at: now, five, week, r5: u.fiveHourResets, r7: u.sevenDayResets }, steps5h: s5, steps7d: s7 })); } catch {}
    const why7 = typeof week !== 'number' ? '' : week >= g.stopAt7d ? `weekly at ${g.stopAt7d}%+` : week + next7 >= 100 ? `weekly: the next ticket (~${next7}%) would pass the limit` : '';
    const why5 = typeof five !== 'number' ? '' : five >= g.stopAt5h ? `5-hour at ${g.stopAt5h}%+` : five + next5 >= 100 ? `5-hour: the next ticket (~${next5}%) would pass the limit` : '';
    if (why7 || why5) { // the weekly limit outlasts the 5-hour one: wait for the limit that binds
      const t = why7 ? r7 : r5;
      say(`budget: stop (${seen}; ${[why7, why5].filter(Boolean).join(', ')}) ${when(t)}`, `resume-at: ${isFinite(t) ? cronAt(t) : 'hourly (reset time unknown)'}`);
    }
    // Go. The safety net is the resume after a hard stop the budget did not see coming (one ticket cost more than measured).
    const nets = [`safety-net: ${isFinite(r5) ? cronAt(r5) : 'hourly'}`];
    if (typeof week === 'number' && week >= g.weeklyNetAt && isFinite(r7)) nets.push(`safety-net-weekly: ${cronAt(r7)}`);
    say(`budget: go (${seen}${next5 ? `; ~${next5}% a ticket` : ''})`, ...nets);
  }

  if (cmd === 'checkpoint') {
    // Saves every change (tracked and untracked; .gitignore and node_modules left out) as a commit on refs/kit/wip/<label>,
    // off every branch: HEAD, the index and the files stay as they are, and nothing pushes it. A usage limit that cuts a
    // build off mid-ticket loses nothing; the ref is shared, so a worktree's checkpoint outlives the worktree.
    const label = String(rest[0] || '').replace(/[^A-Za-z0-9._-]/g, '-');
    if (!label || label.startsWith('-')) stop('usage: node .claude/kit/kit.mjs swarm checkpoint <label> [--dir <worktree>]', 2);
    const di = rest.indexOf('--dir'), cwd = di >= 0 && rest[di + 1] ? rest[di + 1] : '.';
    const tmp = join(tmpdir(), `kit-wip-${process.pid}.index`), idx = resolve(cwd, git(['rev-parse', '--git-path', 'index'], cwd).trim());
    if (existsSync(idx)) copyFileSync(idx, tmp);
    const gi = args => execFileSync('git', args, { cwd, env: { ...process.env, GIT_INDEX_FILE: tmp }, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
    let msg, code = 0;
    try {
      gi(['add', '-A', '--', '.', ...NO_NODE_MODULES]);
      const tree = gi(['write-tree']).trim(), head = git(['rev-parse', 'HEAD'], cwd).trim();
      if (tree === git(['rev-parse', 'HEAD^{tree}'], cwd).trim()) msg = `checkpoint ${label}: nothing to save (no changes since the last commit)`;
      else {
        const sha = gi(['commit-tree', tree, '-p', head, '-m', `wip ${label}`]).trim();
        git(['update-ref', `refs/kit/wip/${label}`, sha], cwd);
        msg = `checkpoint ${label} saved (${sha.slice(0, 7)}). See it: git diff HEAD refs/kit/wip/${label} · take a file back: git checkout refs/kit/wip/${label} -- <file>`;
      }
    } catch (e) { msg = `checkpoint ${label} failed: ${String(e.stderr || e.message).trim().split('\n')[0]}`; code = 1; }
    finally { rmSync(tmp, { force: true }); }
    stop(msg, code);
  }

  if (cmd === 'checkpoints') {
    const out = git(['for-each-ref', 'refs/kit/wip', '--format=%(refname:lstrip=3)  %(objectname:short)  %(committerdate:relative)']).trim();
    console.log(out || 'swarm: no checkpoints');
    exit(0);
  }

  if (cmd === 'checkpoint-drop') {
    const label = String(rest[0] || '').replace(/[^A-Za-z0-9._-]/g, '-');
    if (!label || label.startsWith('-')) stop('usage: node .claude/kit/kit.mjs swarm checkpoint-drop <label>', 2);
    spawnSync('git', ['update-ref', '-d', `refs/kit/wip/${label}`], { stdio: 'ignore' });
    console.log(`swarm: checkpoint ${label} dropped`);
    exit(0);
  }

  if (cmd === 'list') {
    const extra = worktrees().slice(1);
    console.log(extra.length ? extra.map(w => `${w.path}  (${w.branch || 'detached'})`).join('\n') : 'swarm: no worker worktrees');
    exit(0);
  }

  const findWorktree = p => {
    const want = resolve(p || '');
    const w = worktrees().slice(1).find(x => resolve(x.path) === want);
    if (!w) stop(`${p || '(none)'} is not a worker worktree of this repo. See: node .claude/kit/kit.mjs swarm list`);
    return w;
  };
  const remove = w => {
    spawnSync('git', ['worktree', 'remove', '--force', w.path], { stdio: 'ignore' });
    if (w.branch && !/^(main|master)$/.test(w.branch) && !worktrees().some(x => x.branch === w.branch))
      spawnSync('git', ['branch', '-D', w.branch], { stdio: 'ignore' });
  };

  if (cmd === 'drop') {
    const w = findWorktree(rest[0]);
    remove(w);
    console.log(`swarm: dropped ${w.path}`);
    exit(0);
  }

  if (cmd === 'collect') {
    const w = findWorktree(rest[0]);
    const checks = rest.flatMap((a, i) => (rest[i - 1] === '--check' ? [a] : []));
    const base = git(['merge-base', 'HEAD', git(['rev-parse', 'HEAD'], w.path).trim()]).trim();
    git(['add', '-A', '--', '.', ...NO_NODE_MODULES], w.path);
    const changed = git(['diff', '--cached', '--name-only', base, '--', '.', ...NO_NODE_MODULES], w.path).split('\n').filter(Boolean);
    const notes = [];
    for (const c of checks) {
      const mine = existsSync(c) ? readFileSync(c) : null, theirs = existsSync(join(w.path, c)) ? readFileSync(join(w.path, c)) : null;
      if (theirs && mine && !mine.equals(theirs)) notes.push(`the worker changed its copy of ${c} (yours is kept): review why`);
    }
    const keep = changed.filter(f => !checks.includes(f));
    if (!keep.length) { remove(w); stop(`nothing to bring home from ${basename(w.path)} (worktree removed)${notes.length ? `; ${notes.join('; ')}` : ''}`, 0); }
    const patch = git(['diff', '--cached', '--binary', base, '--', ...keep], w.path);
    mkdirSync('.trash/swarm', { recursive: true });
    const file = join('.trash/swarm', `${basename(w.path)}.patch`);
    writeFileSync(file, patch);
    const ok = spawnSync('git', ['apply', '--check', file], { encoding: 'utf8' });
    if (ok.status !== 0) stop(`CONFLICT: ${basename(w.path)} does not apply on the main folder (nothing changed). Patch kept at ${file}, worktree kept. Build this ticket again alone.\n${String(ok.stderr).trim().split('\n').slice(0, 8).join('\n')}`);
    execFileSync('git', ['apply', file]);
    remove(w);
    console.log(`swarm: brought home ${keep.length} file(s) from ${basename(w.path)}: ${keep.join(', ')}`);
    for (const n of notes) console.log(`swarm: NOTE ${n}`);
    exit(0);
  }

  stop('usage: node .claude/kit/kit.mjs swarm prep | collect <worktree> [--check <file>]... | usage | budget | checkpoint <label> [--dir <worktree>] | checkpoints | checkpoint-drop <label> | list | drop <worktree>', 2);
  return 0;
}
