# Performance audit: progress (LP-357)

The playbook is `docs/playbooks/performance-audit.md`. One part per session: do the first part
not ticked here, write its findings into `audit.md`, tick it, stop.

- [x] **Part 1**: hot paths: the endpoints and actions in "What is known", measured, traced, findings written
- [ ] **Part 2**: per-request overhead (guards, interceptors, middleware) and the database (indexes, pool, `autoIndex`, lean/projection)
- [ ] **Part 3**: clients: every request source per screen, polling, revalidation, IndexedDB writes, images, bundle
- [ ] **Part 4…**: the remaining modules in light passes, a few per session (list below)
- [ ] **Last**: verification of all findings in batches, completeness check, fix plan and board slices

## Part 1 (done 2026-12-12)

**What was done**

- Tooling in `scripts/perf/` (read its `README.md` first): a per-request Mongo tracer that names
  the app code behind every operation, a heavy local seeder, a solo measuring run, a phone-sized
  browser run, a database-distance emulator, and the route matrix generator.
- Measured on a local stack with a 120-day account: 41 routes (every hot endpoint in the
  playbook plus the rest of what Home and the workout screens call), and three user actions on
  Home (cold start 19 requests / 223 operations, pull-to-refresh 26 / 346, idle minute 10 / 173).
- Production `[Timing]` lines and Render metrics read for 2026-12-11/12.
- `audit.md`: sections 1 (provisional), 2, 3 (budgets and the CI harness design), 4
  (PERF-001 … PERF-030), 5–7 as far as part 1 goes.
- `routes.md`: all 548 routes; 41 have a verdict, 507 are `pending`.

**What the next parts should know**

- *Reuse the stack.* Docker container `lp-mongo-perf` (port 27041) holds database `lp-perf-1`
  with the seeded account; credentials are in `tmp/perf-audit/creds.json` (git-ignored; if it is
  gone, seed a new database name, the seeder refuses one that has accounts). Start the API with
  `scripts/perf/api.sh lp-perf-1 <trace> 3341`. Port 4200 on the owner's machine is in use by
  another process: leave it alone (the audit used 3341 for the API and 4241 for the web).
- *To give a route its verdict:* add it to `docs/performance/route-verdicts.json`
  (`"METHOD /api/path": { callers, queries, rtt45Ms, cpuMs, bytes, verdict }`) and run
  `node scripts/perf/route-matrix.mjs`. To measure a new route, add a line to `READS` or the
  writes in `scripts/perf/measure.mjs`, or just `curl` it with an `x-perf-tag` header, then
  `node scripts/perf/trace-report.mjs <trace> --ops 'GET /api/…'` shows every operation with
  its `file:line`.
- *Times.* Use solo runs (`measure.mjs`) for CPU and for the 45 ms emulation. Times from the
  browser run are inflated (the browser and the API share the machine) and stack capture adds
  CPU: only counts come from there.
- *Finding numbers continue at PERF-031.*

**Handed to part 2**

- PERF-001 (session read per request), PERF-002 (access: two reads in a row, not shared on
  writes), PERF-003 (idempotency: +3 operations per keyed write): part 1 measured them; part 2
  owns the full audit of the guards and interceptors and may refine the designs.
- CORS preflights are not measured anywhere: `request-timing.ts`, the tracer and the browser
  automation all skip `OPTIONS`. Check `configure-app.ts` for `maxAge`, and count them with a
  real browser against a different origin.
- No `explain()` was run. Filters seen on hot paths that need an index check:
  `workout_sets {userId, exerciseId: {$in}}` and `{userId, exerciseId, sessionId: {$ne}, loggedAt: {$lt}}`
  sorted by `loggedAt`; `meal_entries {userId} → $group foodId` and `{userId, day: {$lte}}`;
  `messages {conversationId, senderId: {$ne}, createdAt: {$gt}}`; `food_posts` pool scan sorted by
  `createdAt` with `audience`/`heldAt`; `post_likes {postId: {$in}}`; `social_connections {pair}`;
  `users {kind: 'page', managers}` and `{kind: 'page', createdBy}`; `auth_sessions {_id, userId, revokedAt, expiresAt}`.
- The boot line "database round trip" is not a distance (PERF-028). The real Atlas region is
  still unknown: section 2 of `audit.md` says how to check it without reading secrets.
- A run of the API under a 0.15 CPU limit was not done (it needs a Linux build of the native
  modules in Docker). It would turn the free-tier estimates into measurements.
- Render: the API restarts about 15 times a day (one per push to `main`); boot cost (index
  builds for 159 models, catalogue seeders) is part 2's. `docs/PLATFORMS.md` says the API is on
  Starter, but Render reports the free plan (0.15 CPU, 512 MB): correct it in the last part.
- Render's log search with a regex text filter returned nothing; plain text filters work.

**Handed to part 3**

- The Home request lists (PERF-025) and the designs that are client-side: PERF-006 (10 s poll of
  the open workout), PERF-011 (refetch of every `/training*` key per acknowledged write; this is
  where "Syncing 1" waits), PERF-020 (one engagement request per post), PERF-027 (badge check on
  every open). Part 1 read the code and measured the server side; part 3 confirms the client
  behaviour on other screens and writes the final designs.
- `/portal` is requested twice on every cold start and refresh; `/themes/active`,
  `/notifications/config` and `/posts/for-you/metrics` are refetched on every refresh.
- Polls found by grep, not yet measured: `/messages/unread` 15 s, `/social/requests/count` 30 s,
  `useSocialApi` 30 s, comments 15 s, activity 60 s (5 min with the live socket up).
- "This phone's storage is not answering" when saving a meal is the IndexedDB stall (LP-166,
  fixed separately): part 1 did not look at it. The server side of a meal save is small
  (5 operations; 9 with a key). What follows the save is not: the Food day refetch is 21
  operations and 48 KB (PERF-026).
- The native apps were not measured.

**Handed to part 4** (modules with no verdict yet; counts are routes)

access 4, account 3, ai 21, analytics 1, auth 36, badges 2, billing 10, boards 23, cashflow 13,
challenges 6, creators 21, dashboard 4, errors 2, feedback 5, fx 3, items 7, loans 15, mcp 16,
media 1, messages 17, notifications 10, nutrition 69, pages 18 (follows included), personal 5,
portal 1, posts 43, programmes 4, roadmap 1, settings 1, social 10, spending 18, stocks 19,
sync-health 1, team 17, themes 5, tournaments 5, training 62, usage 2, verification 6 (507 in all;
`routes.md` is the list).
Also: background sources (crons, intervals, fire-and-forget, live socket, startup), the MCP OAuth
router (not in the route list), and `markDelivered` (PERF-023) as the first background write found.

**Not verified in part 1**

- Targets in section 3 are estimates from the fix designs.
- Free-tier seconds are estimates (local CPU × 2 ÷ 0.15).
- The 45 ms database distance is the owner's figure, used for emulation only.
- `e2e/store/seed-local.mjs` fails with `ADULT_REQUIRED` and drops the database under a running
  API (its indexes are gone until the next boot). Not fixed here (product code and e2e are out of
  scope); worth a small board task in the last part.
