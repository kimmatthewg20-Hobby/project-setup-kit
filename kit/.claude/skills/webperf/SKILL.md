---
name: webperf
description: Use for /webperf, or when Kim asks why a page is slow or how fast the web app is. Audits Core Web Vitals, loading, rendering and network, never fakes a number, and puts findings on the Debt list without changing code.
allowed-tools: Bash Read Glob Grep Agent Edit Write
---

# Web performance audit

Web apps only. Read-only on product code: it writes findings, never fixes.

**Metric honesty:** reading code cannot measure LCP, INP or CLS. No measurement: the scorecard says `not measured` and every finding is `potential impact`. 
Every number names its source (`Field (CrUX)`, `Lab (Lighthouse, local production build, 1 run)`, `Lab (PageSpeed)`); field and lab numbers are never mixed.

## Mode
- **Deep:** Kim gives a Lighthouse or PageSpeed JSON (read it), or the app runs here: `node .claude/kit/kit.mjs check --only build`, start the production server with the launch recipe in `.claude/skills/verify-<app>/` (no recipe: Quick, and say why),
  `node .claude/kit/kit.mjs deps npm lighthouse --why "webperf audit"`, then one lab run per page:
  `npx -y lighthouse@12 http://localhost:<port>/<path> --only-categories=performance --output=json --output-path=.trash/perf/<page>.json --chrome-flags="--headless=new"`.
  No Chrome here: Quick for that page. Never the dev server, never production.
- **Quick** (default when Deep cannot run): read the code, stack and versions first.

## Look at (pages Kim named, else the 3 busiest routes)
1. **Core Web Vitals:** the LCP element is not lazy and gets priority; images and embeds reserve their size; fonts via `next/font` or `font-display: swap`; no long tasks in click handlers.
2. **Loading:** first-load JS per route (build output), code splitting for heavy widgets, Server Components for data and static parts, no blocking third-party scripts, modern image formats.
3. **Rendering:** state where it is used, no blanket `useMemo`, no effect loops, long lists virtualized or paginated, animations on `transform`/`opacity`.
4. **Network and data:** no waterfalls, no over-fetching (`select *`, unpaginated lists, missing indexes), cached static assets.

## Output
```
## Web performance · <date> · <Quick | Deep>
| Metric | Value | Source | Target | Status |   (LCP ≤ 2.5 s, INP ≤ 200 ms field only, TBT ≤ 200 ms, CLS ≤ 0.1, Lighthouse ≥ 90)
Measured: <JSON files, or "none - code reading only"> · Stack: <framework and version>
Findings (worst first, at most 10): [Critical|High|Medium|Low] <title> - <file:line> - <why, with the number or "potential impact"> - <fix in one line>
Good already: <1-3 lines>
```
Add each Critical and High finding to the Debt list in `.claude/memory/health.md` (`perf: <title>`, where, impact), commit only that file (`chore: webperf findings`), offer one next step (`/feature` or `/fix`), and stop the server with the recipe's stop step. Long output goes to `Explore`.
