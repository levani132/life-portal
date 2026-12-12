# Performance audit: the prompt (LP-357)

It measures and documents; it does not fix. The fixes are done afterwards, slice by slice, from
the document it writes (see "Board and handoff" at the end).

**Run it in parts, one session each** (owner, 2026-12-12: a single max-effort ultracode run used
a whole 5-hour allowance in 10 minutes and covered a fraction). Each session reads
`docs/performance/progress.md`, does the next part not yet ticked, commits, ticks it and stops.

| Part | What | Suggested model |
|---|---|---|
| 1 | Hot paths: the endpoints and actions in "What is known", measured, traced, findings written | Fable 5.2 or Opus 5.5, high effort, no ultracode |
| 2 | Per-request overhead (guards, interceptors, middleware) and the database (indexes, pool, `autoIndex`, lean/projection) | Opus 5.5, high |
| 3 | Clients: every request source per screen, polling, revalidation, IndexedDB writes, images, bundle | Opus 5.5, high |
| 4… | The remaining modules, a few per session, in light passes (a one-line verdict is fine for cold routes) | Opus 5.5, medium |
| Last | Verification of all findings in batches, completeness check, fix plan and board slices | Opus 5.5 high, or ultracode |

Paste this into each new session:

```
Read docs/playbooks/performance-audit.md. Do the next part not ticked in docs/performance/progress.md (create that file in part 1), following the prompt below the line. Do only that part, then commit, tick it and stop. Board task: LP-357.
```

---

You are auditing the performance of Life Portal, this repository (Nx monorepo: NestJS 11 +
Mongoose 9 API in `apps/api`, Next.js 16 web app in `apps/web`, Capacitor iOS/Android app in
`apps/mobile`, shared code in `libs/shared`). Read `CLAUDE.md` and
`.specify/memory/constitution.md` first; their rules bind every recommendation you make.

The board task is **LP-357**. Name it in every commit message.

## Why

The owner will not launch until the app is fast everywhere, and today it is not:

- A pull-to-refresh takes many seconds.
- Starting a workout sat on "Starting…" for a long time and then stayed "Syncing 1".
- Saving a meal failed with "This phone's storage is not answering".

They write every endpoint with performance as the first concern, and that is the standard here:
every request does the least work possible, and every screen makes the fewest requests possible.

## Your job

Find **every** performance problem and opportunity in the API, the database, the web and native
clients and the way they talk to each other. Measure what you can. Verify every finding. Write it
all down so precisely that a less capable model, at medium effort, can implement each fix without
re-investigating.

**Do not change product code.** You may commit only:

- `docs/performance/audit.md`, the deliverable (split into `docs/performance/*.md` if it gets
  huge);
- measurement tooling under `scripts/perf/` (load scripts, a query-count harness), if it does not
  touch app code.

Push to `main` only (never a new branch). Before committing, restore generated files:

```bash
git checkout -- apps/mobile/www/index.html apps/web/next-env.d.ts e2e/screenshots 2>/dev/null; rm -rf e2e/results
```

## What is known (from 2026-12-11; verify, do not assume)

**Infrastructure**

- The API runs on Render's **free** plan in Frankfurt: 0.15 CPU, 512 MB. Render metrics show CPU
  pinned at the 0.15 limit for ten minutes during a refresh, and memory at about 413 of 512 MB.
  `docs/PLATFORMS.md` still says Starter (0.5 CPU).
- The database is **MongoDB Atlas M0** (free, shared, throughput-throttled), at about **45 ms
  per query**. At boot the API logs `database round trip Xms`: read it in the Render logs.
  Whether Atlas is in the same region as Render is unknown: say how to check.
- The owner will upgrade the infrastructure. **Every finding must say whether it matters on any
  hardware or only on the free tiers.** The code must be efficient regardless.

**Measurement already available**

- `apps/api/src/app/request-timing.ts` logs `[Timing] slow METHOD /route 812ms queries=N
  status=200` for every request over `SLOW_REQUEST_MS` (default 400). It counts Mongo
  operations per request through `mongoose.set('debug')`. With `SLOW_REQUEST_MS=0` every request
  is logged.
- The Render MCP tools (`list_logs`, `get_metrics`, service `srv-da260qu1egvs739c59o0`) give the
  production `[Timing]` lines and CPU/memory. Use them: production numbers beat local ones.
- `e2e/store/seed-local.mjs` fills a local `lp-e2e` database with realistic demo data (two
  accounts, a food day, two weeks of workouts, posts, a chat). It refuses anything but localhost.
- `integration/` (79 files, `npm run test:integration`, real Mongo via
  `INTEGRATION_MONGODB_URI`) is functional only: nothing asserts query counts.
- There is no load test, benchmark or tracing.
- For a local stack, see "Verifying a change" in `CLAUDE.md`. If neither Docker nor a `mongod`
  binary is available in your environment (a previous cloud session had neither, and the MongoDB
  download host was blocked), say so in the document. Then work from production logs and static
  analysis, and mark every number as **measured (where)** or **estimated (how)**: constitution
  principle 6 applies to this document too.

**Production query counts per request** (after LP-325's per-request memo):

| Endpoint | Queries | Time |
|---|---|---|
| `GET /social/me` | 66–95 | |
| `/posts/for-you` | 84–115 | 3–25 s |
| `/posts/explore` | 105–113 | |
| `/notifications/activity/unseen` | 26–47 | |
| `/dashboard` | 26–40 | up to 18 s |
| `/widgets/today` | 32 | |
| `POST /training/sessions` (workout start) | 47 | 9.6 s |
| `GET /training/sessions/current` | 28 while open | |

**Per request, before any route code**

- `JwtStrategy.validate` runs `auth_sessions.exists(...)` on every authenticated request, with no
  cache.
- `ModuleAccessGuard` runs two queries (users and access_policies), memoized only within one GET,
  so every write repeats them.
- `IdempotencyInterceptor` reads and writes a key and records a sync-health counter on every
  write that carries a key.

**Clients**

- A cold start fires roughly 10–14 requests at once from the shell and Home, then dependent
  ones: the badge check after `/nutrition/profile`, the unseen count after
  `/notifications/config`. Pull-to-refresh refetches every key on screen.
- Polling:
  - unread messages 15 s;
  - the open chat sync 3 s, with a `setInterval` not stopped when hidden;
  - `useSocialApi` 30 s;
  - friend requests 30 s;
  - notifications 60 s;
  - the current workout 10 s;
  - engagement 60 s;
  - comments 15 s.
- `useAction().run` calls `revalidateLinked()` after every write, which refetches every key under
  `/dashboard`, `/loans`, `/cashflow`, `/items`, `/stocks`, `/personal`, `/boards` and
  `/nutrition`.
- `revalidateTraining()` refetches every `/training*` key **once per acknowledged outbox item**,
  so logging a set refetches the whole training tab.
- In the native app, `getWithOfflineCopy` writes IndexedDB after every successful read under
  training, nutrition and social, polled reads included.
- The feed's kept copy is re-written whole on every page added.
- There is no fetch timeout or AbortSignal.
- About 60 raw `<img>` tags against 2 uses of `next/image`.

**Other**

- Mongoose: only `serverSelectionTimeoutMS` is set. The pool is the default, and `autoIndex` is
  on in production.
- There are 13 `@Cron` jobs in the same process, three of them every 1–2 minutes.
- No API response is cached across requests (`no-store` is deliberate for private data). The only
  in-memory caches are for outside providers.
- Known iOS problem (LP-166, `apps/web/src/lib/offline/idb-store.ts`): IndexedDB stops answering
  after the app returns from the background, and every queued write then fails, even online.
  This is being fixed separately; note how it interacts with your findings, but do not re-audit
  it.

## Coverage: all of it

Build the inventory first; it is the backbone of the document:

1. **Every API route.** There are about 545, in 58 controllers across the modules in
   `apps/api/src`. For each route give:
   - module and handler, with `file:line`;
   - who calls it (which screens, components, pollers, the native app, MCP/assistant tools,
     crons, webhooks) and how often (per open, per poll interval, per write, per refresh);
   - the database operations it performs: count them by reading the code path through every
     service it calls, including guards, interceptors and memoized reads, and measure where you
     can;
   - collections touched and whether each query is served by an index;
   - payload size, typical and worst case;
   - a verdict: fine / finding ids.

   Low-traffic admin and owner-only money routes still get a row; they may get a one-line
   verdict.
2. **Every client request source.** For each screen, tab and shell component: what fires on cold
   start, on tab open, on pull-to-refresh, on focus, on a write, and on each poll. Count the
   requests per user action, for the main ones at least: open app, refresh Home, open each tab,
   open a post, open a chat, send a message, log food, start a workout, log a set, finish a
   workout, open a profile or portal.
3. **Every background source.** Crons, intervals, `notify()` and fire-and-forget work, the live
   websocket, the MCP server, startup work (boot time matters: the server restarts on every push
   to `main`).
4. **The database.** Every schema's indexes against the queries actually run: missing ones,
   redundant ones (`meal_entries` has single-field indexes that duplicate compound prefixes),
   ones never used. Also `autoIndex` in production, pool size, `lean()` and projection use,
   `populate`, `countDocuments` against estimates, `$in` batching, aggregation pipelines, writes
   that could be bulk, upserts, and the toJSON transform cost in `baseSchemaOptions`.

## What to look for (not exhaustive: find what this list misses)

**Queries**

- N+1 loops: per item, per post, per author, per exercise, per day.
- `await` in sequence where `Promise.all` would do.
- The same read repeated across services in one request, or across the parallel requests of one
  screen.
- Reads that a join, `$in` or an aggregation could merge.
- Over-fetching: whole documents where three fields would do; arrays loaded only to be counted.
- Unbounded reads: no limit or pagination; history scans that grow with the account's age (a
  114-day streak means a streak computation must not read 114 days of rows on every request).
- Writes on read paths: upserts in GETs, touch-`updatedAt` reads (the nutrition profile read is
  an upsert), "ensure" calls that run on every request.

**Per-request overhead**

- The session check on every request.
- The access guard on writes.
- Idempotency bookkeeping.
- Validation pipes on large bodies.

**Computation**

- Projections and summaries recomputed on every read from all history.
- **Constitution principle 3 forbids persisting derived values.** Where a cache or a stored
  aggregate is the right answer, say so and mark it as a decision for `docs/DECISIONS.md`,
  stating the trade-off. Do not pretend it is free.

**API CPU**

- JSON serialization of large payloads.
- Signed URL generation (R2) per item.
- Crypto (HMAC keys, hashes).
- Regexes.
- Synchronous work that blocks the event loop.
- Startup cost.
- Memory pressure near 512 MB (GC thrash).

**Fan-out and protocol**

- Screens making many requests where one would do (a boot or summary endpoint).
- Dependent request chains (waterfalls).
- Duplicate keys.
- Polling where the live websocket already pushes the change.
- Revalidation that is too broad.
- Refetches triggered per item instead of per batch.

**Transport**

- Response compression (is gzip/brotli on?).
- HTTP keep-alive.
- CORS preflights (`maxAge` is 7200: are custom headers forcing a preflight per request?).
- Payload shapes.
- Image sizes and formats.
- Cache headers on public assets.
- Vercel to Render latency, if the web app proxies anything (`app/web-proxy.ts`).

**Clients**

- Render cost of large lists.
- IndexedDB write amplification.
- Bundle size and code splitting.
- Work at startup on the native app.
- Fetches that never time out.

**Infrastructure**

- What the free tiers cost in seconds, with the numbers.
- What each upgrade (Render Starter or Standard; Atlas Flex or M10; same region) would change.
- Connection pool against Atlas connection limits.

## Method

You are doing **one part** (see the table at the top and `docs/performance/progress.md`). Spend
effort where the traffic is: production `[Timing]` lines show which routes are hot; a cold admin
route gets a one-line verdict, not a trace.

1. **Inventory** (part 1 builds the route table skeleton for every module; later parts fill in
   their rows): routes, callers, frequency.
2. **Trace** each hot path in your part end to end, from client trigger to response, counting
   database operations through every service, guard and interceptor.
3. **Measure**: locally with `SLOW_REQUEST_MS=0` and the seed data, if a Mongo is available; from
   Render `[Timing]` lines and metrics in any case. Record before-numbers for every hot endpoint.
4. **Verify in batches**: before writing a finding, re-read the code path once more to refute it.
   Is it really in the hot path? Is the count right? Is there already a memo or index? Would the
   fix break an invariant (privacy, idempotency, the offline overlay, `baseVersion`, audience
   checks, "derived never persisted")? The last part re-verifies everything with a second pair of
   eyes; do not spawn one checker per finding.
5. **Finish your part, not the audit**: every route or source in your part has a verdict in the
   matrix, `progress.md` says what was done and what the next part should know, and you stop.
   The last part runs the completeness check across the whole document (routes without a
   verdict, collections not index-checked, client sources not mapped) and fills the gaps before
   writing the fix plan.

## The deliverable: `docs/performance/audit.md`

1. **Summary.** The ten changes that buy the most, with expected gains, and what the
   infrastructure upgrade alone would buy.
2. **How it was measured.** Environment, data and tools. What was measured and what was
   estimated.
3. **Budgets.** For every hot endpoint and user action: today's queries, time and payload, and a
   target (for example, `GET /social/me` ≤ 12 queries; app open ≤ 4 requests). Then how to
   enforce them in CI: a query-count assertion in the integration harness, using the same counter
   `request-timing.ts` uses. Design that harness precisely; it is the first slice.
4. **Findings registry.** One entry per finding, `PERF-001` onward:
   - title;
   - location (`file:line`, every one);
   - evidence (measured numbers or the exact code path that proves it);
   - impact (queries, ms or bytes saved × how often it runs), and whether it matters off the
     free tier;
   - fix design: concrete enough to implement without re-investigating (functions to change, the
     new query shape, the index definition, the API shape if one changes, migration notes);
   - invariants at risk, naming the `CLAUDE.md` rule or spec;
   - the test that proves it (the budget assertion, a unit test for domain logic);
   - effort (S/M/L);
   - priority.
5. **Coverage matrix.** Every route, client source, background job and collection, each with its
   verdict and finding ids.
6. **Fix plan.** The findings grouped into ordered, independently shippable slices of one or two
   days each. Each slice lists its findings, the files it touches, its budget assertions and how
   to verify it on production (which `[Timing]` lines should change, and to what). Flag the
   slices that touch privacy-sensitive code or need a `docs/DECISIONS.md` entry, so they get a
   stronger model or a human review.
7. **Refuted and rejected.** Short list.

## Board and handoff

- Only the last part does this. When the document is complete and pushed:
  - create one board task per fix slice (`create_team_task`, status `todo`, epic `platform`,
    description = the slice's section, linking `docs/performance/audit.md`);
  - comment the list of task refs on LP-357;
  - move LP-357 to `aiTest` with a note on what a reviewer should spot-check (five findings
    picked at random, re-verified against the code).
- If the board connector is not available, list the tasks to create in your final message.
- Final message to the owner: the summary section, the slice list in order, and what you could
  not measure and why.
