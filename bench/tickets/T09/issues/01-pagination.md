# 01: Cursor pagination for GET /beneficiaries

Status: open
Blocked by: none
Verify by: handler tests on `GET /beneficiaries` through `createApp(createRepo(data)).handle(req)` with `req.query`

## What to build
Add `limit` and `cursor` query values (`req.query.limit`, `req.query.cursor`, both strings) to `GET /beneficiaries`. The response body becomes `{ items, nextCursor }`.

## Acceptance criteria
- [ ] Items are always in id order. Without `limit`, a page holds at most 50 items.
- [ ] `limit` must be a whole number from 1 to 200 written in digits (`"1"` to `"200"`); anything else (`"0"`, `"201"`, `"-1"`, `"abc"`, `"2.5"`, empty) gives `400` with `{ error }`.
- [ ] `nextCursor` is an opaque string when more items follow, and `null` on the last page. Passing it back as `cursor` returns the next page, with no item repeated or skipped.
- [ ] A `cursor` the server did not issue (garbage text, or one edited by hand) gives `400`.
- [ ] No user still gives `401`.
