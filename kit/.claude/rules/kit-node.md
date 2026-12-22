---
paths:
  - "**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}"
  - "package.json"
  - "tsconfig*.json"
---

# TypeScript and JavaScript

- Strict TypeScript; no `any`. Types come from the schema (`z.infer`), not a second hand-written copy.
- Validate outside data where it enters (forms, params, env, API replies) with Zod or the repo's validator; inside, trust the types.
- One feature, one folder, following the repo's real layout (often `src/features/<x>/`: components, `actions` for writes, `queries` for reads, `schema`, `types`, `index.ts`). Other features import only its `index.ts`. Never invent folders.
- A helper moves to `src/lib/` only once 2+ places use it. Shared UI (`src/components/ui/`) has no data access.
- Files under 200 lines, components under 100: split, do not grow.
- Independent awaits run together (`Promise.all`); no request waterfalls.
- Lists paginate. Columns you filter or sort by have an index.
- Tests use the repo's runner at the public seam. e2e specs live in `e2e/` (Playwright, by role and label).
