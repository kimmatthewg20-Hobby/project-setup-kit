# tupad-pay

Payroll helper for a TUPAD-style emergency employment program. Fake data only.

- Money is always an integer number of centavos (`number`), never a float of pesos.
- `src/server/handlers.ts` is the whole HTTP layer as one pure function: `createApp(repo, deps).handle(req)`.
- Commands: `npm test`, `npm run typecheck`, `npm run lint`.
