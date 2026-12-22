// Commit identity: Kim is the only author and committer of every commit.
//   node .claude/kit/kit.mjs identity <msg-file>     commit-msg hook: strip AI attribution lines, check author and committer
//   node .claude/kit/kit.mjs identity --range A..B   CI: check every commit in a range (author, committer, AI lines)
// Kim's identity comes from .claude/identity.json ({"name","email"}); without it only the attribution lines are checked.
import { readFileSync, writeFileSync } from 'node:fs';
import { exit, git as runGit, readJson, AI_LINE, hasAiLine } from '../lib.mjs';

export async function main(argv) {
  const git = (...args) => runGit(args, { throws: true }).trim();
  const kim = readJson('.claude/identity.json', null);
  const id = kim && kim.email ? kim : null;
  const emailOf = ident => (ident.match(/<([^>]*)>/) || [])[1] || '';
  const fail = lines => { console.error(['Commit identity check failed:', ...lines.map(l => `  - ${l}`)].join('\n')); exit(1); };

  const args = argv;
  if (args[0] === '--range') {
    const range = args[1];
    const problems = [];
    const shas = git('rev-list', '--no-merges', range).split('\n').filter(Boolean);
    for (const sha of shas) {
      const [email, committer, ...body] = git('show', '-s', '--format=%ae%n%ce%n%B', sha).split('\n');
      if (id && email.toLowerCase() !== id.email.toLowerCase()) problems.push(`${sha.slice(0, 7)} author is ${email}, expected ${id.email}`);
      if (id && committer.toLowerCase() !== id.email.toLowerCase()) problems.push(`${sha.slice(0, 7)} committer is ${committer}, expected ${id.email}`);
      if (hasAiLine(body.join('\n'))) problems.push(`${sha.slice(0, 7)} has an AI attribution line`);
    }
    if (problems.length) fail(problems);
    console.log(`commit identity ok (${shas.length} commits)`);
    exit(0);
  }

  const msgFile = args[0];
  if (!msgFile) { console.error('usage: commit-identity <msg-file> | --range A..B'); exit(2); }
  const before = readFileSync(msgFile, 'utf8');
  const after = before.split('\n').filter(l => !AI_LINE.some(re => re.test(l))).join('\n')
    .replace(/\n{3,}/g, '\n\n').replace(/\s+$/, '') + '\n';
  if (after !== before) writeFileSync(msgFile, after);
  if (id) {
    const problems = [];
    const author = emailOf(git('var', 'GIT_AUTHOR_IDENT'));
    const committer = emailOf(git('var', 'GIT_COMMITTER_IDENT'));
    if (author.toLowerCase() !== id.email.toLowerCase()) problems.push(`author is ${author}, expected ${id.email}`);
    if (committer.toLowerCase() !== id.email.toLowerCase()) problems.push(`committer is ${committer}, expected ${id.email}`);
    if (problems.length) fail([...problems, `fix: git config user.name "${id.name}" && git config user.email "${id.email}"`]);
  }
  exit(0);
  return 0;
}
