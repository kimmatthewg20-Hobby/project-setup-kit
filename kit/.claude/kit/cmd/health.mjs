// After a deploy: is the live app answering, and is it the new build? CI runs it after each deploy and rolls back on exit 1.
//   node .claude/kit/kit.mjs health [<url>] [--sha <commit>] [--timeout <seconds>] [--every <seconds>]
//       GET <url> (default: deploy.healthUrl in .claude/kit.json) until it answers 2xx, for up to --timeout seconds (300),
//       trying every --every seconds (10). --sha: the body must also hold the commit's first 7 characters, so an old build
//       that still answers does not count. Exit 0 = healthy, 1 = not healthy in time (CI rolls back), 2 = no URL.
import { exit, parseArgs, settings } from '../lib.mjs';

// One try: { ok, why }. The body is read only for --sha (at most 64 KB, never printed).
export async function probe(url, sha, timeoutMs = 10000) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), redirect: 'follow', headers: { 'cache-control': 'no-cache' } });
    if (!res.ok) return { ok: false, why: `HTTP ${res.status}` };
    if (!sha) return { ok: true, why: `HTTP ${res.status}` };
    const body = (await res.text()).slice(0, 65536);
    return body.includes(sha.slice(0, 7)) ? { ok: true, why: `HTTP ${res.status}, build ${sha.slice(0, 7)}` } : { ok: false, why: `HTTP ${res.status}, but not build ${sha.slice(0, 7)} yet` };
  } catch (e) {
    return { ok: false, why: e && e.name === 'TimeoutError' ? 'no answer in 10 s' : String(e && e.cause && e.cause.code || e && e.message || e) };
  }
}

export async function main(argv) {
  const args = parseArgs(argv, { values: ['--sha', '--timeout', '--every'] });
  const url = args._[0] || settings('health').value.deploy.healthUrl;
  if (!url || !/^https?:\/\//.test(url)) { console.error('health: no URL (pass one, or set "deploy": {"healthUrl": "https://..."} in .claude/kit.json)'); exit(2); }
  const sha = args.values['--sha'] || '';
  const secs = (flag, def) => { const n = Number(args.values[flag] ?? def); if (!(n > 0)) { console.error(`health: ${flag} takes a number of seconds above 0`); exit(2); } return n * 1000; };
  const until = Date.now() + secs('--timeout', 300), every = secs('--every', 10);
  for (let n = 1; ; n++) {
    const r = await probe(url, sha);
    if (r.ok) { console.log(`health: ${url} healthy (${r.why}) after ${n} tr${n === 1 ? 'y' : 'ies'}`); return 0; }
    if (Date.now() + every > until) { console.error(`health: ${url} not healthy in time (${r.why}); CI rolls back`); return 1; }
    console.log(`health: try ${n}: ${r.why}; again in ${every / 1000} s`);
    await new Promise(ok => setTimeout(ok, every));
  }
}
