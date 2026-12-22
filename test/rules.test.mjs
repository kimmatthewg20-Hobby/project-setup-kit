// Path-scoped rules load only on matching files: the stack rules must not load in another stack's usual layout.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { KIT_REPO } from './helpers.mjs';

const globs = name => readFileSync(join(KIT_REPO, `kit/.claude/rules/${name}.md`), 'utf8').split('\n---')[0].split('\n').filter(l => /^\s+- "/.test(l)).map(l => l.match(/"(.+)"/)[1]);
// The glob syntax the rules use: **, *, {a,b}.
const toRe = g => new RegExp(`^${g.replace(/[.+^$()|[\]\\]/g, '\\$&').replace(/\{([^}]*)\}/g, (m, x) => `(${x.split(',').join('|')})`)
  .replace(/\*\*\//g, '\u0000').replace(/\*\*/g, '.*').replace(/\*/g, '[^/]*').replace(/\u0000/g, '(.*/)?')}$`);
const hit = (name, file) => globs(name).some(g => toRe(g).test(file));

test('rules: Next.js and Supabase rules stay out of a Python (FastAPI, Django) repo, and still load on their own files', () => {
  for (const f of ['app/main.py', 'app/routers/users.py', 'migrations/0001_initial.py', 'myapp/migrations/0002_auto.py', 'alembic/versions/1a.py', 'myapp/db/models.py', 'api/views.py'])
    for (const r of ['kit-nextjs', 'kit-supabase']) assert.equal(hit(r, f), false, `${r} on ${f}`);
  for (const f of ['app/page.tsx', 'src/app/layout.tsx', 'app/api/x/route.ts', 'middleware.ts']) assert.ok(hit('kit-nextjs', f), f);
  for (const f of ['supabase/migrations/20260101_init.sql', 'prisma/schema.prisma', 'lib/supabase/server.ts', 'db/schema.ts', 'app/actions/save.ts']) assert.ok(hit('kit-supabase', f), f);
});
