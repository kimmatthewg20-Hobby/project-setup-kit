// Commit identity: Kim (.claude/identity.json {"name","email"}) is the only author and committer; AI attribution lines go.
//   node .claude/kit/kit.mjs identity <msg-file>     commit-msg hook: strip AI lines, check author and committer
//   node .claude/kit/kit.mjs identity --range A..B   CI: check every commit in a range (author, committer, AI lines)
// Without identity.json only the attribution lines are checked.
import { readFileSync, writeFileSync } from 'node:fs';
import { exit, git as runGit, readJson, AI_LINE, hasAiLine } from '../lib.mjs';

const git = (...args) => runGit(args, { throws: true }).trim();
const fail = lines => { console.error(['Commit identity check failed:', ...lines.map(l => `  - ${l}`)].join('\n')); exit(1); };

export async function main([first, range]) {
  const kim = readJson('.claude/identity.json', null);
  const want = kim && kim.email ? kim.email.toLowerCase() : null;
  const check = (prefix, who, email) => (want && email.toLowerCase() !== want ? [`${prefix}${who} is ${email}, expected ${kim.email}`] : []);

  if (first === '--range') {
    const shas = git('rev-list', '--no-merges', range).split('\n').filter(Boolean);
    const problems = shas.flatMap(sha => {
      const [author, committer, ...body] = git('show', '-s', '--format=%ae%n%ce%n%B', sha).split('\n');
      const at = `${sha.slice(0, 7)} `;
      return [...check(at, 'author', author), ...check(at, 'committer', committer), ...(hasAiLine(body.join('\n')) ? [`${at}has an AI attribution line`] : [])];
    });
    if (problems.length) fail(problems);
    console.log(`commit identity ok (${shas.length} commits)`);
    return 0;
  }

  if (!first || first.startsWith('-')) { console.error('usage: node .claude/kit/kit.mjs identity <msg-file> | --range A..B'); exit(2); }
  const before = readFileSync(first, 'utf8');
  const after = `${before.split('\n').filter(l => !AI_LINE.some(re => re.test(l))).join('\n').replace(/\n{3,}/g, '\n\n').replace(/\s+$/, '')}\n`;
  if (after !== before) writeFileSync(first, after);
  if (!want) return 0;
  const emailOf = ident => (git('var', ident).match(/<([^>]*)>/) || [])[1] || '';
  const problems = [...check('', 'author', emailOf('GIT_AUTHOR_IDENT')), ...check('', 'committer', emailOf('GIT_COMMITTER_IDENT'))];
  if (problems.length) fail([...problems, `fix: git config user.name "${kim.name}" && git config user.email "${kim.email}"`]);
  return 0;
}
