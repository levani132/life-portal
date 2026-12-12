# Performance audit (LP-357)

**Status: in progress.** Parts 1 and 2 of the playbook (`docs/playbooks/performance-audit.md`) are
done: the hot endpoints and the three complaints (pull-to-refresh, workout start, saving a meal),
and what every request pays before its own code, with the database under it. What each later part
still owes is in [`progress.md`](progress.md). The route matrix is [`routes.md`](routes.md) (549
routes, 41 with a verdict so far); the collections are in [`collections.md`](collections.md).

Every number below is marked **measured (where)** or **estimated (how)**. Nothing in the product
code was changed.

## 1. Summary (provisional: parts 1 and 2)

What the measurements say, in one paragraph: **the API does five to ten times more database work
per screen than it needs, and on the free tier that work is paid for twice.** Each Mongo operation
costs CPU in the API process (about 0.5–1 ms on a fast laptop core, measured; about 5–9 ms on the
production server, estimated in PERF-031), and Render's free plan lets the process run 15 ms in
every 100. So the 223 operations of one cold start of Home queue for seconds. Part 2 found that the
database itself is close, 3–7 ms away: the "45 ms per query" everybody measured is the wait for the
next slice of CPU. Second, the free database allows 100 operations a second, so one refresh of Home
(346) could not finish in under 3.5 s even on a fast server.

| User action | Requests | Mongo operations | Source |
|---|---|---|---|
| Cold start on Home | 19 | 223 | measured (local browser + tracer) |
| Pull-to-refresh on Home | 26 | 346 | measured (local browser + tracer) |
| Home left open for one minute, workout open | 10 | 173 | measured (local browser + tracer) |
| Start a workout from a plan (5 exercises) | 1 | 41, about 21 round trips in a row | measured (local tracer; 45 ms emulation) |
| Log one set (through the outbox) | 1, then every `/training*` key refetched | 16, about 15 in a row | measured (local tracer) |
| Log one food (through the outbox) | 1, then the food day refetched | 9 | measured (local tracer) |

**Before any code: upgrade both free plans together** (PERF-031, PERF-032). It is the largest single
gain and the only one that needs no release. **Then two one-day fixes part 2 found:** stop reloading
your whole portal every 30 seconds (PERF-043: one open portal uses the whole server 6 seconds out of
35) and stop copying the training history on every read (PERF-033: 24% of the CPU of the hot reads).

The ten changes that buy the most, from what part 1 covers (the last part re-ranks across the
whole audit):

1. **Stop polling the open workout with the full detail** (PERF-006) and stop refetching every
   training key per acknowledged write (PERF-011): removes about 144 operations a minute per
   person with a workout open, and most of what keeps "Syncing 1" on screen.
2. **Batch the per-author checks in feeds** (PERF-017, PERF-019): For You 80–96 → about 30
   operations, Explore 53 → about 16, the friends feed 31 → about 14.
3. **Stop reading the whole set history on every training read and write** (PERF-004, PERF-005):
   the open workout 24 → 8, a logged set 16 → 8, and the cost stops growing with the account's age.
4. **Count, do not build** (PERF-022, PERF-023, PERF-024): the bell, the unread badge and the
   friend-request badge build whole lists to return one number; 38 + 15 + 11 operations → about 12
   in total, on every cold start, refresh and poll.
5. **Cache the two answers every request asks first** (PERF-001, PERF-002): the session check and
   the feature policy. One to three operations and round trips off every one of the 19 requests of
   a cold start. Needs a `docs/DECISIONS.md` entry and a security review.
6. **One engagement read per feed, not one per post** (PERF-020): a refresh sends 10 requests and
   140 operations for numbers the feed response already carries.
7. **Build the portal from what it shows** (PERF-012, PERF-010): `GET /social/me` builds the
   owner's whole Home dashboard and the training summary three times; 51 operations → about 20.
8. **Make the workout start do its work in three steps, not twenty-one** (PERF-007): parallel
   checks, one `insertMany`, no history read for a workout with no sets; 41 → about 16 operations
   and about 21 → 7 round trips in a row.
9. **Stop writing on reads and reading all history for a profile** (PERF-013, PERF-014): settings
   and the food profile are upserts on every read; every weigh-in ever is loaded for Home, the food
   profile and the widgets.
10. **Cut the cold start to one screenful of requests** (PERF-025, with part 3): 19 requests →
    8 or fewer, by dropping duplicates and static reads and merging the shell's small counters.

**What the infrastructure upgrade alone would buy** (estimated from production figures; PERF-031,
PERF-032):

| | Today: free + M0 | 0.5 CPU ($7) | 1 CPU ($25) |
|---|---|---|---|
| `GET /social/me` (95 operations), alone | 5.8 s (measured) | about 1.75 s | about 0.9 s |
| One refresh of Home (346 operations), CPU alone | about 11–21 s | about 3–6 s | about 1.6–3.2 s |
| The same on M0 whatever the CPU | at least 3.5 s | at least 3.5 s | at least 3.5 s |
| API start | 28 s (measured) | about 9 s | about 4 s |

- *Render:* take 1 CPU. Below one whole CPU the process is still frozen part of every 100 ms.
- *Atlas:* M0's 100 operations a second is hidden behind the CPU today and becomes the limit as soon
  as the CPU grows. Flex allows 500; M10 states no limit.
- *The region needs no change:* Atlas is next to Render already (measured).
- After the upgrade a refresh still costs about 1.6–3.2 s of CPU. Reaching "instant" needs the
  code changes: at 80 operations the same refresh is about 0.4–0.7 s of CPU.
- The upgrade does not remove the growth: several reads load an account's whole history
  (PERF-004, PERF-014, PERF-027), so they get slower every week on any hardware.

## 2. How it was measured

**Environment.** Apple Silicon Mac, Node 24.5, MongoDB 7 in Docker on the same machine (`lp-mongo-perf`,
port 27041), the production build of the API (`npx nx build api`, commit `2d614aff`) with
`SLOW_REQUEST_MS=0`, schedules off, and the production build of the web app (`next start`) for the
browser run. Production evidence is from Render.

**Data** (`scripts/perf/seed.mjs`, everything created through the API so snapshots and counters
are the server's own): one person with 120 days of history: 40 own foods, 1,078 meal entries,
60 weigh-ins, 8 lifts, a three-day plan, 60 plan-based workouts with 892 sets (one workout open),
12 friends, 2 pending requests, 24 other accounts, 170 public posts, 96 likes and 32 comments on
their own posts, 3 pages (2 followed), 8 chats of 20 messages. The existing
`e2e/store/seed-local.mjs` could not be used: it fails with `ADULT_REQUIRED` (sign-up now needs
`adult: true`) and makes only two weeks of history.

**Tools** (all under `scripts/perf/`, none touches app code; see its `README.md`):

| Tool | What it does |
|---|---|
| `trace-preload.cjs` | Preloaded into the API process. One line per request: every Mongo operation (collection, method, filter *shape*, the app code that asked, when), the count exactly as `request-timing.ts` counts it, operations that ran after the response, CPU, bytes. |
| `measure.mjs` | Sends the hot reads and writes one at a time, each tagged, so CPU and counts are not mixed. |
| `ui-requests.mjs` | Drives the built web app in a phone-sized Chromium and records every API request per step (cold start, pull-to-refresh, idle minute). |
| `lag-proxy.mjs` | A TCP proxy that adds a fixed round-trip time between the API and Mongo. |
| `trace-report.mjs` | Tables and per-request operation lists from a trace. |
| `list-routes.mjs`, `route-matrix.mjs` | Every route from the source; the coverage matrix. |
| `timing-stats.mjs` | Statistics from production `[Timing]` lines. |

Part 2 added `mongo-plans.mjs` (every command's plan, from the database's own log), `db-distance.mjs`
(the production round trip, from outside), `cpu-report.mjs` (CPU by function) and `preflights.mjs`.

**What was measured, and where**

- *Operation counts, operation lists, bytes*: measured, local stack, 5 runs each (writes once).
  The local counts match production where both exist: `/dashboard` 21 local against 18–38 in
  production, the open workout 24 against 28, workout start 41 against 47, For You 80–96 against
  80–115, `activity/unseen` 38 against 18–47. Production accounts differ in modules and data, so
  the code paths are the same and the numbers are close, not equal.
- *CPU per request*: measured, local, the process's CPU between a request's start and end while no
  other request ran. It includes the tracer's own cost and varies by about ±50% between runs; read
  it as an order of magnitude.
- *Time with a distant database*: measured, local, with `lag-proxy.mjs` adding 45 ms per round
  trip (the figure the owner gave for Atlas; not verified, see below). Dividing a request's time
  by about 50 ms gives how many round trips it makes one after another.
- *Requests per user action*: measured, local browser run at 390×844. Times from that run are not
  used: the browser, the web server and the API competed for the same machine.
- *Production*: `[Timing] slow` lines read from Render logs for 2026-12-12 05:12–05:49 UTC, and
  CPU/memory metrics for 2026-12-11/12. Limits are 0.15 CPU and 512 MB (measured). Memory was
  170–386 MB of 512 over 24 hours (measured). The service ran as 16 different instances in those
  24 hours, that is about 15 restarts a day, one per push to `main` (measured).

- *Part 2, the database:* the whole integration suite (77 suites, 308 tests, all passing) ran against
  a Mongo that logs every command with its plan: 107,380 commands in 858 shapes, touching 126 of the
  133 collections (measured, local). Indexes were compared with those shapes and with the source.
- *Part 2, production (2026-12-12 06:12–07:15 UTC):* 83 `[Timing]` lines, 30-second CPU metrics, three
  starts, and about 120 harmless public requests for the round trip. No secret was read.
- *Transport (measured, production):* both hosts answer HTTP/2 with brotli. `/health` takes 73 ms at
  the median directly and 133 ms through Vercel, which the website uses.

**What was estimated, and how**

- *Seconds on the free tier* (part 1; **too low**, PERF-031 replaces it: 5–9 ms of CPU per operation): local CPU ms × 2 (assumed: Render's shared core is half as fast as an
  M-series core) ÷ 0.15. Not measured: running the API under a CPU limit needs a Linux build of the
  native modules, which was left for a later part.
- *Targets in section 3*: counted from each fix design, not measured.

**What could not be measured in part 1**

- *The real distance to Atlas* (answered by part 2: 3–7 ms, PERF-031). The boot line `database round trip Xms` is not a distance: it
  printed 303.6 ms and 315.7 ms against a Mongo on the same machine (measured, local), because it
  runs while the process is still starting (PERF-028). Production shows 700–1,807 ms for the same
  reason. To check the region: Atlas → the cluster's overview shows provider and region; or
  resolve the cluster's SRV record (`dig +short SRV _mongodb._tcp.<cluster host>`) and reverse-look
  up a member's address. Render Frankfurt is AWS `eu-central-1`. Render's environment variables
  were deliberately not read (they hold secrets).
- *CORS preflights* (answered by part 2: PERF-041). The tracer and `request-timing.ts` both skip `OPTIONS`, and the browser
  automation hides them. Part 2 owns this.
- *CPU pinned at the limit during a refresh* (owner's observation; confirmed by part 2 from the timing of the answers, PERF-031): the metrics at 30-minute
  resolution show no saturation; it needs a 30-second window around a refresh.
- *The native app's own startup and IndexedDB writes*: part 3.

## 3. Budgets

### Today and target, per hot request

The 45 ms column shows how much of a request waits in a row; it is not production time (PERF-031).
Operations are Mongo operations per request. "45 ms" is the request's time with 45 ms added per
database round trip on an idle server (measured, local emulation). Targets are estimated from the
fix designs in section 4; the floor for any authenticated route with a module check is 1–3
operations until PERF-001 and PERF-002 land, 1 after.

| Request | Called | Operations today | 45 ms today | Bytes | Target operations | Findings |
|---|---|---|---|---|---|---|
| `GET /posts/for-you` (first page) | cold start, every refresh | 80–96 (prod 80–115) | 1,238 ms | 5.9 KB | ≤ 30 | PERF-017, PERF-018 |
| `GET /social/me` (full) | own portal, profile | 51 (prod 66–95) | 1,208 ms | 7.1 KB | ≤ 20 | PERF-012, PERF-010 |
| `GET /social/me?widgets=none` | Home; every 30 s | 5 | 272 ms | 0.2 KB | ≤ 3 | PERF-001, PERF-002 |
| `GET /posts/explore` | Search tab | 53 (prod 101–109) | 511 ms | 5.1 KB | ≤ 16 | PERF-017 |
| `GET /posts` (friends feed) | feed, profile lists | 31 | 480 ms | 5.2 KB | ≤ 14 | PERF-017, PERF-019 |
| `GET /posts/:id/engagement` | per post, refresh and 60 s | 14 each | 360 ms | 0.1 KB | 0 extra requests; ≤ 8 for a batch | PERF-020 |
| `GET /notifications/activity/unseen` | cold start, focus, 60 s | 38 (prod 18–47) | 481 ms | 23 B | ≤ 12 | PERF-022, PERF-023 |
| `GET /dashboard` | Home, after writes | 21 (prod 18–38) | 522 ms | 4.4 KB | ≤ 12 | PERF-015, PERF-010, PERF-004 |
| `GET /widgets/today` | native widgets | 25 (prod 32) | 492 ms | 2.3 KB | ≤ 14 | PERF-016 |
| `GET /training/sessions/current` (open) | cold start; every 10 s | 24 (prod 28) | 422 ms | 9.4 KB | ≤ 8, and not polled | PERF-006, PERF-005, PERF-004 |
| `POST /training/sessions` (plan, 5 lifts) | start a workout | 41 (prod 47) | 1,050 ms | 7.7 KB | ≤ 16 | PERF-007 |
| `POST …/sets` (keyed) | every set | 16 | 765 ms | 0.2 KB | ≤ 8 | PERF-008 |
| `POST …/finish` | finish a workout | 27 | 821 ms | 6.9 KB | ≤ 12 | PERF-009 |
| `POST /nutrition/entries` (keyed) | log food offline-capable | 9 | 449 ms | 0.5 KB | ≤ 6 | PERF-003 |
| `GET /nutrition?today=&day=` | Food tab, after food writes | 21 | 427 ms | 48 KB | ≤ 12, ≤ 15 KB | PERF-026 |
| `GET /nutrition/profile` | cold start | 7 | 257 ms | 4.9 KB | ≤ 4 | PERF-013, PERF-014 |
| `GET /messages/unread` | cold start; every 15 s | 12–15 (+6–22 after the response) | 269 ms | 11 B | ≤ 5 | PERF-023 |
| `GET /social/requests/count` | cold start; every 30 s | 11 | 432 ms | 24 B | ≤ 4 | PERF-024 |
| `GET /social/connections` (12 friends) | friends list | 65 | 494 ms | 2.1 KB | ≤ 9 | PERF-024 |
| `PUT /posts/:id/like` (keyed) | like | 24 | 676 ms | 78 B | ≤ 10 | PERF-021 |
| `POST /badges/check` | every cold start and focus | 14 (29 the first time) | 349 ms | 18 B | ≤ 6, once a day | PERF-027 |
| `GET /pages` | cold start, refresh | 8 | 213 ms | 44 B | ≤ 3 | PERF-029 |

### Today and target, per user action

| Action | Today | Target | Findings |
|---|---|---|---|
| Open the app on Home | 19 requests, 223 operations | ≤ 8 requests, ≤ 80 operations | PERF-025 and the per-request findings |
| Pull-to-refresh on Home | 26 requests, 346 operations | ≤ 8 requests, ≤ 80 operations | PERF-020, PERF-025 |
| One idle minute, workout open | 10 requests, 173 operations | ≤ 3 requests, ≤ 15 operations | PERF-006 |
| Start a workout | 1 write (41) + every `/training*` key refetched | 1 write (≤ 16) + 1 refetch | PERF-007, PERF-011 |
| Log a set | 1 write (16) + every `/training*` key refetched | 1 write (≤ 8), no refetch | PERF-008, PERF-011 |
| Log a food | 1 write (9) + the food day (21, 48 KB) | 1 write (≤ 6) + the day (≤ 12, ≤ 15 KB) | PERF-026 |

### Enforcing budgets in CI (the first slice)

The integration suite already boots the real API in-process against a real Mongo
(`integration/harness.ts`, `startApi()`), and `request-timing.ts` already counts operations per
request. The harness only needs to be handed that count.

1. **`apps/api/src/app/request-timing.ts`**: export a listener hook beside the logger, fed from the
   same `Timing` object the log line uses, so the budget and the production log can never disagree:

   ```ts
   export interface RequestTimed { method: string; route: string; status: number; ms: number; queries: number; probe?: string }
   const listeners = new Set<(record: RequestTimed) => void>();
   /** Tests only: called for every request, slow or not, when it finishes. */
   export function onRequestTimed(listener: (record: RequestTimed) => void): () => void {
     listeners.add(listener);
     return () => listeners.delete(listener);
   }
   ```

   In `res.on('finish')`, before the `ms < SLOW_MS` return, call each listener with
   `{ method, route: routePattern(req), status, ms, queries: timing.queries, probe: req.headers['x-lp-probe'] }`
   (only when `listeners.size > 0`, so production pays nothing). No response header: the count is
   final only after the headers are sent.
2. **`integration/harness.ts`**: in `startApi()`, import `onRequestTimed` from the same module
   (the app runs in-process, so it is the same instance) and keep a `Map<probe, RequestTimed>`.
   `call()` sends `x-lp-probe: <uuid>` and, after reading the body, waits for its record (resolve
   from the listener; give up after 1 s and return `queries: -1`). `Answer` gains
   `queries: number` and `ms: number`. Existing tests are unaffected.
3. **`integration/budgets.ts`**: the table, one line per budgeted request, generated from section 3:
   `{ 'GET /dashboard': 21, 'GET /training/sessions/current': 24, … }`. A fix lowers its line in
   the same change.
4. **`integration/perf-budgets.int-spec.ts`**: one file that seeds a fixed small account through
   the API (reuse the calls in `scripts/perf/seed.mjs` at `--days 14 --people 6 --posts 3`: a
   plan with 5 lifts, 7 workouts, one open, 6 friends, 18 posts, 2 chats), then for every line of
   the table sends the request and asserts `answer.queries <= budget`. It prints the actual count
   beside the budget, and fails with "budget can be lowered" when the actual is more than 20%
   under it, so budgets ratchet down and never drift.
5. **Growth checks** in the same file, for the reads that must not grow with history or list
   length: send the request, add data (10 more workouts; 5 more friends; 10 more posts), send it
   again and assert the count is unchanged. These are the tests for PERF-004, PERF-005, PERF-017,
   PERF-019, PERF-023 and PERF-024.
6. It runs in the existing `integration` workflow; no new service. Counts are deterministic (no
   timing), so the test is not flaky. Time budgets are not asserted in CI: they are checked on
   production through the `[Timing]` lines after each slice.

## 4. Findings registry

Each finding says whether it matters on **any hardware** or mostly on the **free tier**.
Priority: P0 first, P3 last. Effort: S under a day, M one to two days, L more. "Queries" and
"operations" mean Mongo operations as `request-timing.ts` counts them. Line numbers are at commit
`2d614aff`.

### Every request

#### PERF-001 The session check is a database read on every authenticated request

- **Where:** `apps/api/src/auth/jwt.strategy.ts:46`; `apps/api/src/auth/sessions.service.ts:70-74` (`isLive`).
- **Evidence:** first operation of every traced request: `auth_sessions.findOne {_id,userId,revokedAt,expiresAt}`. It runs before anything else, so it is always one full round trip in sequence (measured, local: `GET /auth/me` is 2 operations and 101 ms at 45 ms per round trip).
- **Impact:** 1 operation and 1 round trip on each of the 19 requests of a cold start and every poll. **Any hardware** when the database is not next door; CPU cost matters on the free tier.
- **Fix:** an in-process map in `SessionsService`: `liveUntil: Map<sessionId, checkedAtMs>`, bounded (drop the oldest past 5,000). `isLive` answers `true` from the map when the entry is younger than 30 s, else reads and stores. Every path that ends a session in this process (`revoke`, "sign out everywhere", password change, account deletion, suspension) deletes the entry or clears the user's entries, so on one instance sign-out stays immediate. A negative answer is never cached.
- **Invariants:** issue #27, "logout, sign out everywhere and a password change take effect at once". With one instance they still do; with more than one, another instance may accept the token for up to 30 s. That trade-off is a **`docs/DECISIONS.md` entry and needs a human security review**. Nothing is persisted, so principle 3 is not involved.
- **Test:** unit: revoke then `isLive` is false without waiting; integration budget: `GET /auth/me` ≤ 1 on the second call.
- **Part 2:** agreed, with the weight moved: the gain is one operation and its CPU (about 5–9 ms in production, estimated), not a distant round trip. The paths that end a session are `revoke`, `revokeOwn`, `revokeAll` and the reuse branch of `rotate` in `auth/sessions.service.ts`; clear the map in those four. **Account deletion goes around them**: `account/account.service.ts:161` and `:222` write to `auth_sessions` through the store, so they must call a new `SessionsService.forget(userId)` as well, or a deleted account's token would work for up to 30 s more. The live socket asks `isLive` too, when it opens and every 5 minutes (`live/live.ts:86`, `:203`): it must use the same method, so a sign-out still closes sockets.
- **Effort / priority:** S / P1.

#### PERF-002 The access check is two reads in sequence, repeated for every other account and on every write

- **Where:** `apps/api/src/access/access.module.ts:119-123` (`forUser`), `:125-153` (`readAccess`: `users.findById` then `feature_policies.findOne`), `:185` (`require`); `apps/api/src/common/request-memo.ts:17-23` (memo only for GET and HEAD); `apps/api/src/posts/posts.service.ts:157-160` (`enabled` calls `forUser` per author).
- **Evidence (measured, local):** every module-guarded request starts with `users.findOne` then `feature_policies.findOne`, one after the other. For You reads the pair 13 times (26 of its 84 operations, once per distinct author), `/social/connections` 13 times, a like 5 times (10 of its 24 operations: writes share nothing).
- **Impact:** 2 operations and 2 round trips on almost every request; 10–26 on feed and social reads. **Any hardware.**
- **Fix:** (a) keep `feature_policies` in memory in `AccessService`: one `find()` of the whole collection (it has one row per cohort), refreshed at most every 60 s, and dropped by the method that saves a policy (`AccessController`'s policy write). `readAccess` and `forUsers` then read only `users`. (b) Let writes share the access answer too: in `requestMemo()` open the store for every method, but keep `perRequest` GET-only by default and add `perRequestAlways(key, read)` used only by `AccessService.forUser`; a request never changes its own caller's cohort mid-request, and the admin route that does can call `forgetRequest('access:<id>')`. (c) Batch other accounts with `forUsers` (see PERF-017, PERF-024).
- **Invariants:** a suspended or disabled account must lose access at once (spec 039, spec 041): the `users` read stays per request; only the policy is cached, and only for 60 s. The developer's feature switches then take up to a minute to apply on another instance: note it in `docs/DECISIONS.md`.
- **Test:** unit: saving a policy clears the cache; integration budgets on `GET /training/profile` (4 → 2) and `PUT /posts/:id/like`.
- **Part 2:** agreed. `forUsers` also reads the whole policy collection each time (`access/access.module.ts:164`), so the cache serves both. `ActingGuard` (`pages/pages.module.ts:625`) was checked: it reads nothing unless `x-lp-act-as` is sent. With PERF-001 and this, a guarded read costs one operation before its own work (the `users` row) instead of three.
- **Effort / priority:** S / P0.

#### PERF-003 A keyed write pays three more operations, two of them in sequence

- **Where:** `apps/api/src/idempotency/idempotency.interceptor.ts:118` (`claim`, an insert before the handler), `:126` and `:186` (`finish`, an update awaited before the response), `:98-110` (`counted` → `sync-health` `bulkWrite`).
- **Evidence (measured, local):** `POST /nutrition/entries` is 5 operations without a key and 9 with one; at 45 ms per round trip 271 ms against 449 ms. A logged set is 11 against 16.
- **Impact:** every write the native app and the offline outbox send (they always carry a key): +2 round trips. **Any hardware** with a distant database.
- **Fix (designed in part 2):** keep the claim, awaited, before the handler: it is the guarantee. Then, in `run()`:
  1. Return the result as soon as the handler finishes and store the answer behind it. Keep the pending `finish` promises in a `Set`, and wait for them in `beforeApplicationShutdown` (the app already enables shutdown hooks, and every push restarts it). A repeat that arrives before the answer is stored gets 409 `IDEMPOTENCY_IN_PROGRESS`, which the outbox already retries.
  2. Separate the two failures. Today `finish` runs inside the `try` around the handler, so when the write succeeds but storing its answer fails, the `catch` deletes the key and answers 500; the phone sends the write again and it can be done twice (read from the code, not reproduced). A failed `finish` must be retried once, then logged, and must leave the key `running`.
  3. Count sync health in memory (`Map<day|metric|key, count>`), written with one `bulkWrite` every 30 s and at shutdown.

  Result: 3 more operations become 2, and one wait instead of two.
- **Invariants:** spec 027 (a retried write replays the stored answer), spec 035 (counters hold no person). A crash in the moment between the write and its stored answer can repeat a write after 2 minutes (`STALE_RUNNING_MS`); that window exists today and step 1 makes it one database call longer, for a client that also lost the answer. Writes that carry their own id (spec 028, 029, 032) are safe regardless. Note it in `docs/DECISIONS.md`. Counters lose at most 30 s in a crash, which spec 035 allows for a health figure.
- **Test:** the existing idempotency integration tests, plus the budget for `POST /nutrition/entries` keyed. New: a `finish` that throws once leaves one row written and the second send answered, not run; shutdown waits for a pending `finish`.
- **Effort / priority:** M / P2.

### Training

#### PERF-004 Every training read and write loads the whole set history of the exercises involved

- **Where:** `apps/api/src/training/progress.service.ts:87-95` (`load`), `:97-166` (`read`: `workout_exercises.find`, `workout_sets.find` with no projection and no limit, then `workout_sessions.find` for every session those sets belong to). Callers on hot paths: `sessions.service.ts:909` (`detailOf`: the open workout, start, finish, every session read), `progress.service.ts:173` (`figuresForSet`: every logged or edited set), `summary.service.ts` (`recentRecords`, used by `/dashboard`, `/widgets/today`, `/training/summary` and the portal).
- **Evidence (measured, local, 120-day account):** in each of those requests: `workout_sets.find {userId, exerciseId: {$in: [5–8 ids]}}` returning every set ever logged for those lifts (up to all 892), full documents, then `workout_sessions.find {_id: {$in: [60]}}` (all 60 workouts). It runs twice in a full `GET /social/me`.
- **Impact:** payload from Mongo and CPU grow with the account's age on the most frequent training requests (the open workout is polled every 10 s). **Any hardware**: it gets slower every week.
- **Fix:** three steps, in order. (1) *Projection* (S): in `read`, select only `sessionId workoutExerciseId exerciseId order type reps weightGrams assistGrams durationSeconds distanceMeters loggedAt` and for sessions `day startedAt` (already). (2) *Do not load history where no mark can exist* (S): `detailOf` skips `progress.load` when the session has no sets (a workout just started), and asks only for exercises that have at least one set in this session; `recentRecords` already limits itself to exercises done in the window. (3) *A per-process cache of the computed progress* (M): `Map<userId, Map<'exerciseId:measure', ExerciseProgress>>`, filled by `read`, dropped for the user by every write in `SessionsService` that creates, edits or deletes a set, a workout exercise or a session, by the workout import, and by a weigh-in write when the measure needs body weight; bounded to a few hundred users. Records are still computed from the event rows by the same pure function, never stored.
- **Invariants:** principle 3: step 3 is an in-memory cache of a derived value, not a stored one, but it is the first of its kind here and **needs a `docs/DECISIONS.md` entry** (trade-off: a missed invalidation shows a stale record mark until the next write or restart; with more than one instance each keeps its own). "A corrected or deleted set moves every record at once" must stay true: invalidate on every set write. Imported workouts are never compared (LP-291).
- **Test:** growth check: the open workout's operation count and response are the same before and after adding 10 finished workouts; unit test for the invalidation list (one per write method).
- **Effort / priority:** S + S + M / P0 for steps 1–2, P2 for step 3.

#### PERF-005 "Last time" is three queries per exercise

- **Where:** `apps/api/src/training/sessions.service.ts:959-985` (`previousSets`), called from `detailOf` at `:909`.
- **Evidence (measured, local):** for a 5-exercise workout: 5 × `workout_sets.findOne` (latest earlier set), then 5 × `workout_sessions.findOne` and 5 × `workout_sets.find`: 15 of the 24 operations of `GET /training/sessions/current`, in two rounds.
- **Impact:** 15 operations on every poll of an open workout, on start and on finish. **Any hardware.**
- **Fix:** one aggregation on `workout_sets` instead of the loop: `$match {userId, exerciseId: {$in}, sessionId: {$ne: id}, loggedAt: {$lt: before}}`, `$sort {exerciseId: 1, loggedAt: -1}`, `$group {_id: '$exerciseId', sessionId: {$first: '$sessionId'}}` (served by the index `{userId, exerciseId, loggedAt: -1}`); then one `workout_sets.find {userId, $or: [{exerciseId, sessionId} …]}` sorted by `order, loggedAt`, and one `workout_sessions.find {_id: {$in}}` for the days. 15 → 3. Run it in the same `Promise.all` as today.
- **Invariants:** "last time" is the most recent session *that started before this one* and excludes this session; imported sessions count as today.
- **Test:** the existing `sessions.service.spec.ts` cases for `previous`; growth check: the count does not change between a 3-exercise and an 8-exercise workout.
- **Effort / priority:** S / P0.

#### PERF-006 The open workout is polled every 10 seconds with the full detail

- **Where:** `apps/web/src/lib/training-offline.ts:161` (`refreshInterval` 10 s while `status === 'open'`); `apps/api/src/training/sessions.service.ts:221` (`current`) → `detailOf`.
- **Evidence (measured, local browser):** 5 of the 10 requests of an idle minute on Home; each is 24 operations, 9.4 KB and about 24 ms of CPU (laptop core). That is 144 operations a minute for one person who is resting between sets.
- **Impact:** estimated from the CPU figure: about 5 ms of CPU per second per open workout on Render's core, 3% of the free plan's whole allowance per person training. With PERF-004 it also re-reads the lift history each time. **Any hardware** for the database load; the CPU share is a free-tier problem.
- **Fix:** the workout only changes when this person writes to it, on this device (already shown from the outbox overlay) or another. (1) Publish a live event from every `SessionsService` write (`this.live?.publish([userId], { type: 'training' })`, as messages do) and let the client refetch `CURRENT_KEY` on it; (2) keep a safety poll of 60 s only while the live socket is down, as `notifications.tsx:94` does; (3) until then, a cheaper poll: `GET /training/sessions/current?since=<updatedAt>` answering 204 when neither the session nor its newest set changed (2 operations). Part 3 confirms the client side and the offline overlay.
- **Invariants:** spec 028: the workout on screen is the cached copy plus the outbox's writes; never compute records in the overlay. The poll must stay off while the page is hidden.
- **Test:** screen test: an idle minute with a workout open makes at most one `sessions/current` request; integration budget for the `since` form.
- **Effort / priority:** M / P0.

#### PERF-007 Starting a workout makes about 21 round trips one after another

- **Where:** `apps/api/src/training/sessions.service.ts:153` (retry lookup), `:161` (open lookup), `:164` (`assertFreeId`), `:166` → `:747` (`planWorkout`), `:169` (insert), `:190` → `:780-830` (`addPlanned`: `lastDoneOptions`, the exercise reads, then `this.exercises.create` inside a `for` loop at `:807`), then `detailOf` (`:903-952`).
- **Evidence (measured, local):** 41 operations for a 5-exercise plan day (47 in production for the owner's plan). The five `workout_exercises.insertOne` run at t = 16, 18, 20, 21, 23 ms, one after another. With 45 ms per round trip the request takes 1,050 ms on an idle server. Production logged 9.6 s (owner, 2026-12-11), which is this sequence on a CPU-starved server.
- **Impact:** the "Starting…" wait. **Any hardware** with a distant database: the time is the number of sequential steps.
- **Fix:** (1) run the three independent checks together: `Promise.all([retried, open, assertFreeId, planWorkout])` (4 rounds → 1; keep the order of the *decisions* the same). (2) Build all planned rows first and insert them with one `insertMany(rows, { ordered: true })`; on a duplicate key fall back to the existing per-row path so a retried start still completes (`finishPlanStart`). (3) The response for a new workout: skip `progress.load` (no sets, so no marks: PERF-004 step 2) and use the batched `previousSets` (PERF-005). Expected: 41 → about 16 operations, about 21 → 7 sequential rounds.
- **Invariants:** spec 028: the session `id` and the plan rows' `plannedRowId(requestId, planExerciseId)` ids are the client's and must stay exactly as derived; `ID_TAKEN` and `SESSION_CONFLICT` must still be raised before anything is inserted; `planned` and `plan` are copied from the plan at start and never from the request (spec 023).
- **Test:** the existing start tests in `sessions.service.spec.ts` and the offline-sync integration tests; budget `POST /training/sessions` ≤ 16; a test that a start interrupted after the session insert still finishes on retry.
- **Effort / priority:** M / P0.

#### PERF-008 Logging one set reads the session twice and the lift's whole history

- **Where:** `apps/api/src/training/sessions.service.ts:640` (`ownedExercise`), `:641` (retry lookup), `:643` (`assertFreeId`), `:646` (last order), `:654` (`ownedSession`, only when `loggedAt` is sent), `:656` (insert), `:671` (the session again, to close a pause), then `progress.service.ts:173` (`figuresForSet` → PERF-004).
- **Evidence (measured, local):** 16 operations with a key (11 without), all in sequence: 765 ms at 45 ms per round trip.
- **Impact:** every set of every workout. **Any hardware.**
- **Fix:** read the session once at the top together with the other lookups: `Promise.all([ownedExercise, retried, assertFreeId, lastOrder, session])`, and pass that session to both the clock clamp and `closePause`. `figuresForSet` needs the earlier sets of this one exercise only: with PERF-004 step 1 it is a narrow read; with step 3 it is free. Expected: 16 → 8.
- **Invariants:** client times are clamped to the session's start (`clientTime`); `requestId` retries return the first answer; `ID_TAKEN`.
- **Test:** existing set tests; budget `POST …/sets` keyed ≤ 8.
- **Effort / priority:** S / P1.

#### PERF-009 Finishing a workout rebuilds the whole detail

- **Where:** `apps/api/src/training/sessions.service.ts:354-376` (`finish`: session, last set, `dropUnloggedPlanned` at `:846-855`, update), then `:226` (`detail` → the session again → `detailOf`).
- **Evidence (measured, local):** 27 operations, 821 ms at 45 ms per round trip.
- **Impact:** once per workout, but it is the moment the person watches the screen. **Any hardware.**
- **Fix:** reuse the session row `finish` already holds (apply the update's fields to it instead of reading it again), and let `detailOf` benefit from PERF-004 and PERF-005. Expected: 27 → about 12.
- **Invariants:** finishing drops not-done plan rows (issue #15) before the detail is built; `version` is not bumped by finish (spec 030).
- **Test:** existing finish tests; budget ≤ 12.
- **Effort / priority:** S / P2.

#### PERF-010 The training summary is rebuilt up to three times in one request

- **Where:** `apps/api/src/training/summary.service.ts:93-146` (`summary`, not memoized; five to six rounds: sessions ×3 + profile, then sets + exercises, then records + next plan workout, then other workouts + streak). Callers: `dashboard.service.ts:128` (`build`), `dashboard.service.ts:82` (`portalCards`, with `withoutImports`), `training/portal.service.ts:94`, `widgets/widgets.module.ts:70`.
- **Evidence (measured, local):** in a full `GET /social/me` the same seven-query block appears three times (via the portal, via `build`, via `portalCards`). `/dashboard`, `/widgets/today` and `/training/summary` each pay 12–15 operations for it.
- **Impact:** about 30 operations of the 51 in the portal read. **Any hardware.**
- **Fix:** (1) wrap it like `ownStreak` is already wrapped: `perRequest('training-summary:<userId>:<today>:<withoutImports>')` with `copyOf`. (2) Make the plain summary derive the `withoutImports` variant in memory: read the recent sessions once without the import filter and compute both shapes from the rows (the filter only drops rows where `imported` exists). (3) Put the three rounds that do not depend on each other into one `Promise.all` (`otherThisWeek` and `ownStreak` do not need `records`).
- **Invariants:** LP-291/LP-303: other people never see imported workouts in the count, minutes, last workout or streak; the portal's card carries the record only when records are shared.
- **Test:** `summary.service.spec.ts` for both variants from one read; budget on `GET /social/me`.
- **Effort / priority:** S / P1.

#### PERF-011 Every acknowledged training write refetches every training read, and "Syncing" waits for it

- **Where:** `apps/web/src/lib/training-offline.ts:60` (`moduleWrites('training.', () => revalidateTraining())`), `apps/web/src/lib/training.ts:35-37` (`mutate` of every key starting `/training`), `apps/web/src/lib/offline/settling.ts:30-40` (an item stays "settling" until that refetch ends).
- **Evidence:** code path (verified by reading); server cost per refetch measured locally: `sessions/current` 24 + `summary` 15 + `profile` 4 operations, plus whatever else under `/training` is mounted (plans, history, the exercise list).
- **Impact:** a logged set costs its own 16 operations and then 43 or more for the refetch; the pill reads "Syncing 1" until the slowest of those reads returns. This is the second half of the owner's workout-start complaint. **Any hardware**; worst on the free tier.
- **Fix:** the overlay already shows the write; the acknowledgement's response body is the truth for that row. On `onWriteDone`, write the response into the cache for the keys it concerns (`CURRENT_KEY`, `sessionKey(id)`) with `mutate(key, data, { revalidate: false })`, release "settling" at once, and refetch only what the write can change that the response does not carry: nothing for a set, `/training/summary` for start and finish. Batch: when several items settle within 300 ms, refetch once. Part 3 measures the client side and writes the final list of keys per write kind.
- **Invariants:** spec 028 (the overlay's ops are idempotent; never compute records or ranks in it); a failed send is never dropped silently.
- **Test:** screen test: logging three sets in a row makes three writes and at most one `/training/summary` read.
- **Effort / priority:** M / P0.

### Home, portal and widgets

#### PERF-012 The portal builds its owner's whole Home dashboard to pick the cards it may show

- **Where:** `apps/api/src/dashboard/dashboard.service.ts:71-96` (`portalCards` → `build(ownerId, today)` at `:74`, then `training.summary(…, { withoutImports: true })` at `:82`); `apps/api/src/social/shared-widgets.service.ts:45-75` (`forViewer`), `:79-100` (`widget`).
- **Evidence (measured, local):** `GET /social/me` (full) is 51 operations, 7.1 KB, 79–103 ms of CPU, 1,208 ms at 45 ms per round trip; production 66–95 operations and once 12.3 s. The trace shows `DashboardService.build` running inside it (settings upsert, food summary, weigh-ins, the training summary), beside the portal's own training and food reads of the same data.
- **Impact:** the most expensive read of the profile tab, and the same path runs for every friend's portal (their dashboard is built for the viewer). **Any hardware.**
- **Fix:** `portalCards` needs only the cards of the modules passed in. Add `DashboardService.cardsFor(userId, today, modules)` that builds just those summaries (for `training`: the one summary, shared through PERF-010's memo; money and the rest only when asked) and have both `build` and `portalCards` use it. Expected: 51 → about 20.
- **Invariants:** spec 046: a portal card shows what Home's card shows minus what the owner does not share: never a quick action or alert; training needs workouts shared and carries the record only with records shared; food has no card here. A viewer must never trigger a read of a module the owner did not select and share.
- **Test:** integration: the portal's cards are unchanged for owner, friend and stranger; budget `GET /social/me` ≤ 20.
- **Effort / priority:** M / P1.

#### PERF-013 Reading settings or the food profile is a write

- **Where:** `apps/api/src/settings/settings.module.ts:166-173` (`get`: `findOneAndUpdate` with `upsert`, a hydrated document and `toJSON`, not memoized); `apps/api/src/nutrition/nutrition.service.ts:716-728` (`profile`: the same, memoized per GET).
- **Evidence (measured, local):** `user_settings.findOneAndUpdate … upsert` in `/dashboard`, `/portal`, `/badges/check` and twice in `/social/me`; in `/social/connections` it runs 12 times, once per friend, on the *friends'* settings rows. `nutrition_profiles.findOneAndUpdate … upsert` in `/dashboard`, `/nutrition`, `/nutrition/profile`, `/widgets/today`, `/badges/check`, `/social/me`.
- **Impact:** a write lock and a journal write where a read would do, on the hottest reads; hydration plus `toJSON` on each. **Any hardware**; on Atlas M0 writes are the throttled kind.
- **Fix:** read first: `findOne({ userId }).lean()`; only when it is missing run the existing upsert. Map the lean row through the same shape `toJSON` gives (`id`, no `_id`): add a small `toDto(lean)` beside each. Wrap `SettingsService.get` in `perRequest('settings:<userId>')` with `copyOf`.
- **Invariants:** "a field may not appear in `$set` and `$setOnInsert`" stays as is (the upsert path is unchanged); defaults must still appear for a user seeded straight into Mongo; never `default: 0` on optional money fields (the lean read returns what is stored, which is the point).
- **Test:** unit: first read creates, second read performs no write (spy on `findOneAndUpdate`); integration: `GET /settings` after a `PUT` returns the same body as before the change.
- **Effort / priority:** S / P1.

#### PERF-014 Every weigh-in ever is loaded, as hydrated documents, for Home and the profile

- **Where:** `apps/api/src/nutrition/nutrition.service.ts:961-969` (`listWeighIns`: `find({ userId }).sort({ day: 1 })`, no `lean`, `toJSON` per row). Callers: `:880`, `:924`, `:1111`, `:1749`, `:1814`, `:1889`.
- **Evidence (measured, local):** `weigh_ins.find {userId} sort{day}` in `/dashboard`, `/nutrition/profile`, `/nutrition`, `/widgets/today`, `/badges/check`, `/social/me`. 60 rows for the test account; a daily weigher has 365 a year.
- **Impact:** grows with the account; hydration is the expensive part on a small CPU. **Any hardware** for the growth.
- **Fix:** (1) `lean()` plus a `toWeighIn(row)` mapper (same fields as `toJSON`). (2) Give callers what they need: the profile, Home card and widgets need the latest weigh-in and a short trend: `weighInsSince(userId, fromDay)` and `latestWeighIn(userId)` (index `{userId, day}`); only the weight chart and the badge inputs need the full list.
- **Invariants:** body weight is whole grams; the day is the eater's day; `version` on weigh-ins (spec 030) must survive the mapper.
- **Test:** unit for the mapper against `toJSON`; growth check on `GET /nutrition/profile`.
- **Effort / priority:** S / P1.

#### PERF-015 The dashboard starts with three reads in a row and repeats shared work

- **Where:** `apps/api/src/dashboard/dashboard.service.ts:98-100` (`settings.get`, then `access.forUser`, then `fx.displayFor`), `:110-135` (the summaries in one `Promise.all`).
- **Evidence (measured, local):** 21 operations, about 10 round trips in sequence (522 ms at 45 ms), 35–41 ms of CPU; production 18–38 operations and up to 18 s (owner, 2026-12-11).
- **Impact:** Home's main read, and `revalidateLinked()` refetches it after every write in the money, food and board modules. **Any hardware.**
- **Fix:** `Promise.all([settings.get, access.forUser])`; the rest comes from the shared fixes (PERF-004, PERF-010, PERF-013, PERF-014). Expected: 21 → about 12 operations and about 5 rounds.
- **Invariants:** only the selected and available modules are built; money stays online-only.
- **Test:** budget `GET /dashboard` ≤ 12 for the seeded account (training + nutrition selected).
- **Effort / priority:** S / P1.

#### PERF-016 The native widgets' read repeats Home's work and scans the food history

- **Where:** `apps/api/src/widgets/widgets.module.ts:37` (`today`), `:46` (`food` → `nutrition/nutrition.service.ts:822-831` `quickLog`: up to 2,000 entries with their `facts`; `nutrition/nutrition.service.ts:902` `loggedDays`: `distinct('day')`), `:70` (`training` → `summary` and `training/portal.service.ts:66-76` `weekStreak`, a second streak read beside `ownStreak`).
- **Evidence (measured, local):** 25 operations (32 in production), 34 ms of CPU, 492 ms at 45 ms per round trip.
- **Impact:** runs when the app comes to the foreground and after writes that change a widget. **Any hardware.**
- **Fix:** share `ownStreak` instead of the second streak read; `quickLog` selects `slot foodId amount unit` and the food names only (drop `facts` unless the widget shows calories: check `WidgetQuickFood`), over 30 days not 2,000 rows; the shared fixes cover the rest.
- **Invariants:** the widget shows no private module the person did not select.
- **Test:** budget ≤ 14.
- **Effort / priority:** S / P2.

### Feeds and social

#### PERF-017 Feed cards check each author with four single reads

- **Where:** `apps/api/src/posts/posts.service.ts:404-436` (`readableAuthor`: `graph.between`, `enabled` → `access.forUser`, `social.postAuthor` at `social/social.module.ts:434`); `posts/posts.service.ts:377-402` (`readable`), `posts/posts.service.ts:893` (`forYouCard`), `posts/posts.service.ts:757-790` (`scanPublic`); `posts/post-engagement.service.ts:383-385` (comment authors).
- **Evidence (measured, local):** per distinct author: `social_connections.findOne {pair}`, `users.findOne`, `feature_policies.findOne`, `social_profiles.findOne`. For You: 12 authors → 48 of 84 operations. Explore: 10 authors → 40 of 53. The LP-156 cache shares them per author within a request but still reads one author at a time. `forYouEligible` has already read the same accounts in batch (`access.forUsers` at `posts/posts.service.ts:878`) a few lines earlier.
- **Impact:** the largest single block in every feed. **Any hardware.**
- **Fix:** fill the `AuthorFactsCache` for the whole page before building cards: `authorFacts(viewerId, authorIds)` = `Promise.all([graph.betweenMany(viewerId, ids)` (one `find {pair: {$in}}`), `access.forUsers(ids)`, `social.authors(ids)` (exists, `social/social.module.ts:241`)`])`, then set one resolved promise per author in the map. `readableAuthor` is unchanged: it finds every author already there. 4 × N → 3 (2 with PERF-002).
- **Invariants:** each post's own audience, hold (`heldAt`, spec 039), link grant and block are still decided post by post by `canReadFoodPost`; a blocked pair must never see each other; an author without `social`, `nutrition` and `foodPosts` shows nothing. `forUsers` must keep giving the same answer as `forUser` (the code comment promises it; add the test).
- **Test:** the feed integration tests (blocked, private, held, link-only); a test that `forUsers` equals `forUser` for every cohort and for suspended and page accounts; growth check: For You's count is the same with 6 and 12 authors on the page.
- **Effort / priority:** M / P0. **Privacy-sensitive: audience checks.**

#### PERF-018 Every first page of For You rebuilds the whole candidate pool

- **Where:** `apps/api/src/posts/for-you.service.ts:73-85` (`page`: no cursor → `build`), `:130-203` (`build`: filter, 400 newest public posts as full documents, every page id via `social.allPageIds` at `social/social.module.ts:322` with `limit(5000)`, 100 people's posts, eligibility, preferences, interactions, likes/comments/reposts of every candidate, the previous session, `replaceOne`); `posts/for-you.service.ts:277-314` (`serve`: the filter, preferences and eligibility again).
- **Evidence (measured, local):** 80–96 operations, about 25 rounds in sequence, 1,238 ms at 45 ms per round trip, 37–56 ms of CPU, with only 170 posts in the database. `post_likes.find {postId: {$in: [162]}}` returns every like on every candidate. Production: 80–115 operations, 3–25 s.
- **Impact:** runs on every cold start and every pull-to-refresh of Home. CPU and memory grow with the number of public posts and their likes (up to 400 posts × all their likes). **Any hardware.**
- **Fix:** (1) pass `filter` and `preferences` from `build` into `serve` (saves 5 operations and 3 rounds). (2) Project the pool scan to what ranking reads: `userId createdAt caption publication.title publication.kind` (check `postTopics`), and read the 10 full documents only for the page served (already done at `posts/for-you.service.ts:291`). (3) `engagedMembers`: replace the three `find`s with `$group` counts of distinct `userId` per post, excluding hidden authors in the `$match`. (4) Run the independent steps together: `[filter, pageIds, preferences, previous]`, then `[rows, peopleRows]`, then eligibility, then `[interactions, engaged]`. (5) Cache `allPageIds` in memory for 60 s (it holds no private data: page ids are public). Expected: about 96 → 30 operations with PERF-017, about 25 → 8 rounds.
- **Invariants:** a refresh still leads with posts not yet shown (`unseenFirst`); the session row is replaced in one step (the comment above `posts/for-you.service.ts:190` explains the production 500 this avoids); held posts and blocked or muted authors never enter the pool; ranking stays a pure function with `now` and `seed` passed in (principle 5).
- **Test:** `for-you.service.spec.ts` unchanged; budget ≤ 30; growth check with twice the posts.
- **Effort / priority:** M / P1.

#### PERF-019 The friends feed asks "did I report this post" once per post

- **Where:** `apps/api/src/posts/posts.service.ts:908` (`card` calls `readable(viewerId, row, cache)` without `reportedIds`), `:388-399` (the per-post `reports.exists`), `:660-676` (`list`).
- **Evidence (measured, local):** 12 × `post_reports.findOne {userId, postId}` in one `GET /posts` (31 operations).
- **Impact:** 12–25 operations per feed page. **Any hardware.**
- **Fix:** in `list`, read the viewer's reports for the page once (`reports.find({ userId, postId: { $in: ids } }).select('postId')`, as `forYouEligible` does at `posts/posts.service.ts:867`) and pass the set to `card` → `readable`. For a repost, include the originals' ids.
- **Invariants:** a post the viewer reported stays hidden from them, reposts of it included.
- **Test:** existing report tests; growth check on `GET /posts`.
- **Effort / priority:** S / P1.

#### PERF-020 Each post on screen fetches its own engagement, on refresh and every minute

- **Where:** `apps/web/src/components/post-engagement.tsx:56` (`refreshInterval: inView ? 60_000 : 0` on `/posts/:id/engagement`); `apps/api/src/posts/post-engagement.service.ts:233` (`counts`: 5 operations) behind `posts.service.ts:441-449` (the readable check: 4) and the guards.
- **Evidence (measured, local browser):** a pull-to-refresh on Home sent 10 `GET /posts/:id/engagement` requests, 14 operations each (140 of the refresh's 346), although the feed response it refetched in the same refresh already carries each card's counts (`PostEngagementService.attach` at `posts/post-engagement.service.ts:249`: 5 operations for all 10 posts).
- **Impact:** 10 extra requests per refresh, and one per visible post per minute. **Any hardware.**
- **Fix:** client: when a feed page arrives, write each card's counts into the engagement key's cache (`mutate(key, data, { revalidate: false })`) and leave engagement keys out of `refreshAll()` when their feed is refetched in the same pass. For the minute poll, one batched read: `GET /posts/engagement?ids=a,b,c` (new route, `@ForPages()` as the single one is) answering through `attach` after one page-level readable check (PERF-017's batch). Part 3 confirms the client design.
- **Invariants:** counts are only for posts the viewer can read now (audience, block, hold): the batch must run the same check; `no-store`.
- **Test:** screen test: refresh of a 10-post feed makes no `/engagement` request; integration test for the batch route's audience check.
- **Effort / priority:** M / P1.

#### PERF-021 A like is 24 operations

- **Where:** `apps/api/src/posts/post-engagement.service.ts:315` (`setLike` → `posts.detail` at `posts.service.ts:466` → `read` `:446` → `readable`), `:318` (the upsert), `:233` (`counts`: 5 operations), plus the access pair five times (PERF-002) and the idempotency three (PERF-003).
- **Evidence (measured, local):** 24 operations, 676 ms at 45 ms per round trip, for one upsert and a 78-byte answer.
- **Impact:** the most common social write. **Any hardware.**
- **Fix:** PERF-002 removes 8; `setLike` needs the readable check but not the full `detail` DTO: call `assertReadable` (`posts.service.ts:441`); return the counts from two reads run together. Expected: 24 → about 10.
- **Invariants:** a like on a post the person cannot read is refused; a like/unlike pair in the outbox cancels only when `!maybeSent` (spec 031); the notification is never awaited.
- **Test:** existing like tests; budget ≤ 10.
- **Effort / priority:** S / P2.

#### PERF-022 The bell's number builds the whole Activity feed, twice

- **Where:** `apps/api/src/notifications/notifications.service.ts:594-597` (`unseen` → `activityCount` and `badgeCount`), `:585-591` (`badgeCount` → `activityCount` again), `:572-582` (`activityCount` → `rows`), `:538-553` (`rows`: every activity source, 100 rows each).
- **Evidence (measured, local):** 38 operations for a 23-byte answer: every source query appears twice (`2x` in the trace), plus the unread-messages count (PERF-023). Production 18–47 operations, up to 1.8 s.
- **Impact:** on every cold start, on focus and every 60 s (5 min while the live socket is up). **Any hardware.**
- **Fix:** (1) compute `activityCount` once in `unseen` and pass it to `badgeCount` (or memoize with `perRequest`): 38 → 21. (2) Later, cheaper sources: each source gets an optional `count(userId, since)` that uses `countDocuments`/`exists` with the same filter instead of loading and grouping rows; `groupActivity` is only needed for the list. Mark (2) as part 4's to design per source.
- **Invariants:** blocked people's actions and the member's own actions do not count (except `selfAllowed` types); the count is of *grouped* unseen items, so step 2 must group the same way or the number changes: keep step 1 exact and treat step 2 as a product decision.
- **Test:** unit: `unseen` calls `rows` once; budget ≤ 21 after step 1.
- **Effort / priority:** S / P0 (step 1).

#### PERF-023 Unread messages are counted with one query per conversation, and a read triggers writes

- **Where:** `apps/api/src/messages/messages.service.ts:1128-1139` (`unreadCount`: `conversations.find … limit(500)` then one `messages.exists` per conversation), `:1067-1090` (`inbox`: one `countDocuments` per conversation; `$sort` + `$group` over every message of every conversation), `:692-712` (`markDelivered`, started by both reads: per conversation `exists` then `updateOne` then a live publish that reads `users`, one after another).
- **Evidence (measured, local, 8 chats):** `GET /messages/unread` 12–15 operations, plus 6–22 more after the response (24 on the first call: 8 × three steps); `GET /messages/conversations` 14.
- **Impact:** polled every 15 s; grows with the number of conversations (up to 500 → 500 queries). **Any hardware.**
- **Fix:** one aggregation for all conversations: `$match {conversationId: {$in: ids}, senderId: {$ne: userId}, unsentAt: {$exists: false}}`, `$lookup`-free: because each conversation has its own `lastReadAt`, send `$or: [{conversationId: a, createdAt: {$gt: readA}}, …]` and `$group {_id: '$conversationId', n: {$sum: 1}}` (cap n at `UNREAD_CAP` in code). Use it in `unreadCount` (count groups), `inbox` (the per-row number) and `markDelivered` (which conversations have something new: then one `bulkWrite` and one publish). `markDelivered` keeps its 10-second throttle.
- **Invariants:** `docs/modules/messages.md`: sync is the presence signal and is not touched here; unsent messages and the member's own never count; a page's inbox follows the same rule.
- **Test:** `messages.service.spec.ts` for the three callers; growth check: the count is the same with 2 and 8 conversations.
- **Effort / priority:** M / P1.

#### PERF-024 The friend-request badge and the friends list build full people cards

- **Where:** `apps/api/src/social/social.module.ts:871-880` (`requests/count` calls `connections(…, { kind: 'incoming' })` and counts the page), `:732-775` (`connections`: per row `profiles.findOne`, `enabled` → `access.forUser`, and through the shared-widgets path `settings.get` and `training_profiles.findOne`).
- **Evidence (measured, local):** `GET /social/requests/count` 11 operations for 2 pending requests and a 24-byte answer; `GET /social/connections` 65 operations for 12 friends: five per friend, one of them an upsert on the friend's settings (PERF-013).
- **Impact:** the count runs on every cold start, refresh and every 30 s. **Any hardware.**
- **Fix:** `requests/count`: `graph.countIncoming(userId)` = one `countDocuments` on `social_connections` with the filter `graph.list` uses for `incoming` (blocked pairs excluded), after the page check; do not build cards. If requests from accounts without the social feature must not count, filter with one `access.forUsers(ids)`. `connections`: read the page's profiles with one `find({ userId: { $in } })`, access with `forUsers`, and whatever the card needs from settings and training profiles with one `find` each: 65 → about 9.
- **Invariants:** spec 040: a page has no friends or requests; a blocked account is listed only under `blocked`; someone blocked before they made a profile is still listed by account name.
- **Test:** existing social integration tests; growth checks on both routes.
- **Effort / priority:** S (count) + M (list) / P0 for the count, P2 for the list.

#### PERF-025 A cold start of Home is 19 requests; a refresh is 26

- **Where:** the shell (`apps/web/src/components/app-shell.tsx`, `portal-shell.tsx`, `notifications.tsx`, `messages.tsx`), Home (`home-dashboard.tsx`, `posts.tsx`), `lib/badges.ts:43`, `lib/hooks.ts:156-162` (`refreshAll`).
- **Evidence (measured, local browser):** cold start: `/auth/me`, `/themes/active`, `/portal` ×2, `/notifications/config`, `/ai/plan`, `/pages`, `/nutrition/profile`, `/social/requests/count`, `/social/me?widgets=none`, `/training/sessions/current`, `/dashboard`, `/messages/unread`, `/messages/presence`, `/posts/for-you/metrics`, `/training/profile`, `POST /badges/check`, `/follows/suggested`, `/posts/for-you`: 223 operations. A refresh repeats 16 of them and adds 10 engagement reads: 346 operations. Seven of the cold-start requests return under 150 bytes.
- **Impact:** on 0.15 CPU the 19 requests queue behind each other: estimated 2.3–3.6 s of CPU for the batch. Browsers also allow only six HTTP/1.1 connections per host, so some wait for a slot if the API is not served over HTTP/2 (part 2 checks). **Any hardware** for the round trips; severe on the free tier.
- **Fix (direction; part 3 owns the design):** drop the duplicate `/portal`; do not refetch static reads on refresh (`/themes/active`, `/notifications/config`, `/posts/for-you/metrics`); one `GET /shell` for the small counters and flags the shell needs (`requests/count`, `messages/unread`, `activity/unseen`, `pages` yes/no, `ai/plan`), built from the cheap count queries of PERF-022–024; run the badge check at most once a day per device (PERF-027).
- **Invariants:** a route is closed to pages unless marked (spec 040): the merged read needs the same markers as its parts; the service worker never caches `/api`; private responses stay `no-store`.
- **Test:** screen test asserting the number of API requests on cold start (≤ 8) and refresh (≤ 8).
- **Effort / priority:** M / P1.

#### PERF-026 The food day is 48 KB and reads the food list three times

- **Where:** `apps/api/src/nutrition/nutrition.service.ts:1747-1762` (`overview`), `:239` (`listFoods`, called from `overview`, from `listSavedMeals` at `:1319` and from `cheatInfo` at `:1539`, without a projection), `:268-284` (`usageByFood`: a `$group` over every meal entry of the person, three times per request), `:1145` (`readEntries` four times with overlapping ranges: `:1762`, `:1712`, `:1692`), `:645` (`hasPublicFoodsToImport`).
- **Evidence (measured, local):** 21 operations, 47,989 bytes, 28 ms of CPU. The response carries all 40 foods and the saved meals inline; the aggregate scans all 1,080 entries each time.
- **Impact:** the Food tab's read, the log sheet's read, and the refetch after every food write (`revalidateLinked`). The aggregate grows with the diary. **Any hardware.**
- **Fix:** memoize `listFoods` and `usageByFood` per request (`perRequest`, `copyOf`); read the widest entry range once and slice it in memory for the day, the week and the recents; bound `usageByFood` to the last 180 days (`day: {$gte}` uses `{userId, day}`); part 4 decides whether the food list moves out of the day response into its own cached key (the offline cache keeps 2,000 foods, spec 029, so the shape matters there).
- **Invariants:** a logged meal's `facts` are a snapshot, never refreshed; archived foods are never listed in the picker; the Food day is the one cached read with a query string (spec 029).
- **Test:** budget ≤ 12; growth check with twice the entries.
- **Effort / priority:** M / P2.

#### PERF-027 The badge check reads the whole diary and every workout on each app open

- **Where:** `apps/web/src/lib/badges.ts:43` (`POST /badges/check?today=`, after `/nutrition/profile` on every cold start; it ran again within the idle minute); `apps/api/src/badges/badges.service.ts:264` (`check`) → `:140-162` (`evaluate`), `apps/api/src/nutrition/nutrition.service.ts:906-913` (`badgeInputs`: `meal_entries.find {userId, day: {$lte}}` selecting `day amount facts` for every entry ever), `training/sessions.service.ts:122` (`finishedDays`: every finished workout).
- **Evidence (measured, local):** 14 operations (29 the first time), 15–19 ms of CPU for an 18-byte answer, with 1,080 entries; all of them are loaded and summed in Node.
- **Impact:** grows with the diary (a year is about 3,300 rows per check). **Any hardware.**
- **Fix:** (1) client: check at most once per local day per device, and after a write that can earn a badge (a logged meal, a finished workout), not on every open. (2) server: sum energy per day in Mongo (`$group` by `day` of `amount × facts.energyKcal / 100`: confirm against `entryTotals` first; if the formula is not expressible, select only the numeric fields it needs), and bound streak inputs to the days since the last award where the badge definition allows.
- **Invariants:** awards are written once and never edited (`$setOnInsert`); progress is always derived; evaluation runs only when the browser asks (no event bus); badges read other modules only through their exported reads.
- **Test:** `badges.service.spec.ts`; screen test: two cold starts on one day send one check.
- **Effort / priority:** S (client) + M (server) / P1 for the client step.

### Smaller

#### PERF-028 The boot line "database round trip" does not measure the database

- **Where:** `apps/api/src/app/request-timing.ts:58` (`logDatabaseDistance`), started from `apps/api/src/app/configure-app.ts:24` while the app is still starting.
- **Evidence (measured, local):** 303.6 ms and 315.7 ms against a Mongo on the same machine, where a query takes about 1 ms; production prints 700–1,807 ms. The pings share the event loop with module start-up, index creation for 159 models and the catalogue seeders.
- **Impact:** a misleading number in every deploy's log; the "45 ms per query" figure cannot be confirmed from it. No runtime cost.
- **Fix:** run it 10 s after `listen` (a `setTimeout(...).unref()`), take the minimum of 5 pings as well as the median, and log both.
- **Invariants:** none.
- **Test:** none needed (a measurement).
- **Part 2:** confirmed: 13–22 ms on this machine in other starts, 700–1,500 ms in production, where the true figure is 3–7 ms (`db-distance.mjs`).
- **Effort / priority:** S / P1 (it decides how the infrastructure question is answered).

#### PERF-029 `GET /pages` is eight operations for a person with no pages

- **Where:** `apps/api/src/pages/pages.module.ts:187-196` (`mine`: `access.forUser`, then together `users.find {kind, managers}`, `users.findById` for the limit, `users.countDocuments {kind, createdBy}`, `social.summaries`, and `onPlus` at `:147` → `ai/ai-core.ts:571-575`, an `entitlements` read).
- **Evidence (measured, local):** 8 operations, 44 bytes, on every cold start and refresh; production once 10.4 s with 9 operations (a CPU burst).
- **Impact:** small per call, on every app open. Mostly **free tier**.
- **Fix:** the five reads already run together, so the cost is their number, not their order. The shell only needs "does this person manage a page": answer that from the first read and fetch the limit, the created count, the person's photo and the Plus tier only on the pages screen (`GET /pages?detail=1`), or fold the yes/no into the shell read (PERF-025).
- **Invariants:** spec 040/041: page limits and Plus rules unchanged.
- **Test:** budget ≤ 3 for a person with no pages.
- **Effort / priority:** S / P3.

#### PERF-030 Page suggestions load up to 500 page accounts on every Home open

- **Where:** `apps/api/src/follows/follows.module.ts:103-125` (`suggested`), `pages/pages.module.ts:788-793`.
- **Evidence (measured, local):** 9 operations, 421 ms at 45 ms per round trip; `users.find {kind: 'page', …} limit(500)` each time, then a follower count per result.
- **Impact:** on every cold start and refresh of Home. **Any hardware** as pages grow.
- **Fix:** fetch on Home only while the suggestion card is shown, and not on refresh; keep the page list in memory for 60 s (public data); count followers with the one `$group` it already has.
- **Invariants:** blocked pages and pages the person manages are never suggested; no follower list anywhere, only a count.
- **Test:** budget ≤ 5.
- **Effort / priority:** S / P3.

### The server and the database (part 2)

Line numbers in PERF-031 and later are at commit `e69dab68`.

#### PERF-031 The API waits for its CPU allowance, not for the database

- **Where:** `render.yaml` (`plan: free`); every request.
- **Evidence:**
  - The database is close. `GET /health` (no query) and `GET /public/creators/bio/<nobody>` (exactly one query) differ by 2.5–3.4 ms at the median and 7.0–7.4 ms at the minimum, two runs of 30 (measured, production, `db-distance.mjs`, idle server). The "45 ms per query" is not distance.
  - The server runs in slices. Of 83 `[Timing]` lines from 06:12–06:22 UTC, 96% finish within 10 ms of a multiple of 100 ms; 20% would by chance (measured, Render logs). That is how Linux enforces a 0.15 CPU limit: 15 ms of work, then frozen until the next 100 ms period. A request that needs a little more than one slice waits about 45 ms for the next, which is where the figure comes from (estimated: half of 85 ms).
  - One operation, with the code around it, costs about 5–9 ms of CPU there against 0.5–1 ms locally (estimated two ways: `GET /social/me`, 95 operations, median 5,845 ms × 0.15 ÷ 95 = 9.2 ms, and the burst below, 29 s × 0.15 ÷ 934 = 4.7 ms). That is far more than the twice part 1 assumed. A likely reason, not proved: the process restarts about 15 times a day, so much of the code runs before V8 has optimised it.
  - In the burst of 06:12:28–06:12:57 the server ran 934 operations for 53 requests, 32 a second: `/dashboard` 12.3 s, `/posts/explore` 13.8 s, `/social/me` 17.8 s, and `/auth/me` 1.8 s for 2 operations (measured).
- **Impact:** every second of waiting in the owner's three complaints that is not the phone's storage. **Free tier** in this severity; the work itself is **any hardware**.
- **Fix:** (1) Upgrade Render: $7 a month buys 0.5 CPU, $25 buys 1 CPU and 2 GB (render.com/pricing, read 2026-12-12). `GET /social/me` would go from 5.8 s to about 1.75 s, or 0.9 s (estimated: same CPU, larger share). Recommended: the 1 CPU plan, because below one whole CPU the freezing stays, only shorter. (2) Treat **operations and CPU per request** as the two budgets; round trips in sequence matter much less than part 1 said, because each costs 3–7 ms, not 45 (the 45 ms wait comes with CPU used, not with each round trip). Findings that only run reads in parallel (PERF-015, half of PERF-007) drop in value; findings that remove operations keep theirs.
- **Invariants:** none.
- **Test:** repeat `db-distance.mjs` and the 100 ms check after the upgrade: the finish times should stop clustering.
- **Effort / priority:** S / P0 (the owner's decision; it costs money).

#### PERF-032 The free database allows 100 operations a second: the next wall

- **Where:** Atlas M0; no setting in the code.
- **Evidence:** MongoDB's documentation (read 2026-12-12): M0 allows 100 operations a second and pauses a connection for a second above it, 500 connections, 10 GB in and 10 GB out per 7 days, 0.5 GB of storage, no Performance Advisor. Flex allows 500 a second. M10 states no such limit. One refresh of Home is 346 operations (measured, local).
- **Impact:** hidden today, because the API's CPU cannot pass about 16–32 operations a second (estimated: 150 ms ÷ 5–9 ms; the worst burst reached 32). With 1 CPU it could reach 110–210, and then one refresh needs at least 3.5 s on M0 whatever the CPU (estimated: 346 ÷ 100), and two people refreshing share that. **Free tier** as a limit; **any hardware** as the reason to cut operations.
- **Fix:** upgrade both together, Flex at least; M10 if the owner wants the Performance Advisor and no limit. Set an Atlas alert on the Opcounters metric at 70 a second. The counts in section 3 are the real cure: at ≤ 80 operations a refresh fits inside one second even on M0.
- **Invariants:** none.
- **Test:** none; watch the Opcounters chart.
- **Effort / priority:** S / P0 (the owner's decision).

#### PERF-033 A quarter of the API's CPU copies training history

- **Where:** `apps/api/src/training/progress.service.ts:94` (`load`: `copyOf(await perRequest(…))`); `apps/api/src/common/request-memo.ts:46` (`copyOf`).
- **Evidence (measured, local CPU profile, the five hottest GETs × 150):** `copyOf` is about 24% of all busy time, and 2,938 ms of its samples come from `load`. The result holds every set three times (`sets`, `byId`, `rows`) and the shared `sessions` map once per exercise, and all of it is copied, also on writes, where nothing is shared. One copy costs 3.3 ms of CPU at 60 workouts, 15.5 ms at one year, 38.3 ms at two years (measured, synthetic data of that size).
- **Impact:** `/dashboard`, `/social/me`, the open workout and every logged set. 24% of the CPU of those reads now, and it grows with the account's age. **Any hardware.**
- **Fix:** return the shared answer without copying. Type the return as `Promise<ReadonlyMap<string, DeepReadonly<ExerciseProgress>>>` so a caller that changes it does not compile. All callers were read and none changes it: `training/sessions.service.ts:911`, `training/summary.service.ts:168`, `training/progress.service.ts:179`, `:207`, `:260`. Keep `copyOf` where the answer is small (`training/summary.service.ts:57`, `training/profile.service.ts:25`, the four in `nutrition/nutrition.service.ts`). PERF-004 later makes the read itself small; this does not need to wait for it.
- **Invariants:** LP-325 (an answer shared within a request must not be changed by one of its readers): now enforced by the type.
- **Test:** unit: two `load` calls inside `withRequestMemo` return the same object; a spec that freezes the result deeply and runs the dashboard, portal and open workout on it.
- **Effort / priority:** S / P0.

#### PERF-034 Every start sends 426 index commands that do nothing

- **Where:** `apps/api/src/app/app.module.ts:59-65` (Mongoose options: `autoIndex` and `autoCreate` left on).
- **Evidence (measured, local, the server's own log):** a start against a complete database runs 133 `create` and 293 `createIndexes` in about 0.5 s. Turning both off saves 0.20–0.24 s of the 1.8 s of start-up CPU.
- **Impact:** about 15 starts a day. On M0, 426 commands are over 4 s of the whole database allowance (estimated: ÷ 100 a second) at the moment the first requests arrive. **Free tier** mostly; on a larger database it is tidiness.
- **Fix:** set `autoIndex: false, autoCreate: false` when `NODE_ENV === 'production'`, and add a `SchemaSync` provider that runs once after the connection opens: hash every registered model's `schema.indexes()` (sorted, with options), read one row of a new `schema_state` collection, and when the hash is the same, stop. When it differs, run `createIndexes()` for each model one after another, then store the hash. `FORCE_INDEXES=true` skips the comparison (for an index dropped by hand in Atlas). A normal start is then 1 operation instead of 426, and a release that adds an index still builds it by itself. The same provider drops the indexes listed in PERF-038, by name.
- **Invariants:** unique indexes are guarantees (idempotency keys, badge awards, `workout_sets {userId, requestId}`), so on a failed build do not store the hash, and log an error. `schema_state` goes into `ACCOUNT_PLAN` as `kept` (spec 038; a test fails otherwise). A fresh database (integration, e2e) has no row, so it builds everything as today.
- **Test:** integration: the first start builds, the second sends no `createIndexes`; adding an index to a schema changes the hash.
- **Effort / priority:** M / P1.

#### PERF-035 The API takes 28 seconds to start in production

- **Where:** `apps/api/src/main.ts:15`; imports at `apps/api/src/billing/billing.ts:6` (Stripe, switched off), `ai/chat-providers.ts:2` and `nutrition/meal-guess.ts:3` (Anthropic), `notifications/push-sender.ts:4-5`, `auth/google/google-oidc.ts:2`.
- **Evidence:** 28–29 s from "Running node" to "listening" on three starts (measured, Render logs), 16 s of it before Nest logs anything, spent loading 2,723 files. Locally the same start is 1.8 s of CPU (measured). Loading costs, local: Anthropic 60 ms, Stripe 42 ms, the MCP SDK 42 ms, `libphonenumber-js` 21 ms, Google 11 ms, web push 9 ms. A start writes 727 log lines.
- **Impact:** 15 times a day the new instance competes for CPU and then answers with unoptimised code: the first call of each hot read takes 1.5–2.4 times its later ones (measured, local). **Free tier** for the 28 s (about 4 s at 1 CPU, estimated); cold code is **any hardware**.
- **Fix:** (a) the upgrade; (b) load Stripe, Anthropic and Google with `await import()` inside the method that first needs them, as a plain object (about 110 ms of 1,800, so about 1.7 s in production, estimated); (c) set Nest's log levels to `['error', 'warn', 'log']` and silence `RoutesResolver`, `RouterExplorer` and `InstanceLoader` in production; (d) restart less: a push that changes only `apps/web`, `apps/mobile`, `docs` or `e2e` should not redeploy the API (Render's `buildFilter.paths` in `render.yaml`). (d) is worth the most.
- **Invariants:** `app.module.spec.ts` must still build every provider. `buildFilter` must include `libs/shared/**`, `package*.json` and `render.yaml`, or a shared formula ships to the web alone.
- **Test:** a docs-only push creates no Render deploy.
- **Effort / priority:** S / P1.

#### PERF-036 A read of more than 101 rows costs a second command nobody counts

- **Where:** `training/progress.service.ts:104-109` (sets, workout exercises), `nutrition/nutrition.service.ts:1146` (`readEntries`), `posts/for-you.service.ts` (the pool of 400).
- **Evidence (measured, local, the server's log):** MongoDB's first batch is 101 documents; the rest comes with `getMore`. 918 commands of the hot requests included 39 `getMore`s (21 for sets, 14 for workout exercises), which neither `request-timing.ts` nor part 1's tracer counts.
- **Impact:** one more round trip and one more operation against M0's limit per large read. **Any hardware**, small.
- **Fix:** bounding the reads is PERF-004, PERF-014 and PERF-018. Until then add `.batchSize(1000)` to those four reads. In the budget harness count `getMore` too (driver command monitoring, test only), so a budget cannot be met by one enormous read.
- **Invariants:** none.
- **Test:** the harness reports no `getMore` on a budgeted request.
- **Effort / priority:** S / P2.

#### PERF-037 Seven queries have no index that fits them

- **Where, and the index to add:**

  | Query | Runs | Index |
  |---|---|---|
  | `users {kind: 'page', …}`, `follows/follows.module.ts:107` | every open and refresh of Home | `{kind: 1}`, partial `{kind: 'page'}`, in `auth/schemas/user.schema.ts` |
  | `social_profiles {kind: 'page'}`, `social/social.module.ts:322` | every For You build | `{kind: 1, userId: 1}`, partial `{kind: 'page'}` |
  | `food_posts {audience, deleted: {$ne: true}, userId: {$nin}}` sorted by `createdAt`, `posts/posts.service.ts:762` and `:840`, and the For You pool | Search tab, For You | `{audience: 1, createdAt: -1, _id: -1}`, replacing `{audience, deleted, createdAt, _id}` |
  | `billing_customers {subscriptionId}`, `billing/billing.ts:535`, `:560`, `:567`, `:669` | every payment webhook | `{subscriptionId: 1}` sparse |
  | `nutrition_health {deviceKeys.hash}`, `nutrition/health.service.ts:168` | every phone health sync | `{'deviceKeys.hash': 1}` sparse |
  | `foods {sourceRef: {$in}}` across all accounts, `nutrition/nutrition-publication.service.ts:518` | a page's insights; deleting an account | `{sourceRef: 1}` sparse |
  | `team_tasks {foundInId}`, `team/team.module.ts:291` | opening a task | `{foundInId: 1}` sparse |

- **Evidence (measured, local, `explain` with and without the index, then removed):** suggested pages 28 → 3 documents read, page ids 28 → 3 (both were whole-collection scans), Explore 170 → 25 with no sort in memory. `deleted: {$ne: true}` is a range, so the present index cannot deliver the order and Mongo sorts every public post.
- **Impact:** small today (28 accounts, 170 posts in the test data); the first three and `foods` grow with every sign-up and every public post. **Any hardware.**
- **Fix:** add the seven; they are built by PERF-034, or by today's `autoIndex`.
- **Invariants:** none: the same rows come back.
- **Test:** integration: `explain()` on the first three has no `COLLSCAN` and no `SORT`.
- **Effort / priority:** S / P1.

#### PERF-038 Thirty-one indexes only cost

- **Where:** the collections and indexes are listed in section 5. Most come from `@Prop({ index: true }) userId` on a schema that also declares `{userId, …}`.
- **Evidence (measured, local):** 24 indexes are the beginning of another index of the same collection, so Mongo can use the longer one. Seven more serve no query in the code: `meal_entries {foodId}`, `{savedMealId}`, `{cheatMealId}`, `{mealLogId}`, `foods {archived}`, `food_posts {deleted}`, `social_profiles {discoverable}` (each query on those fields also names `userId`). `meal_entries` carries 455 KB of indexes for 352 KB of data, and logging one food updates nine of them.
- **Impact:** less work per write, less of M0's 0.5 GB, faster builds. Too small to feel. **Any hardware.**
- **Fix:** remove `index: true` (or the `.index()` line) from the schemas, and drop the old ones by name in PERF-034's provider, ignoring "index not found". Mongoose never drops an index by itself, so without that step nothing changes in production. `{userId, day: -1}` on `meal_entries` goes too: `{userId, day, slot}` read backwards serves the same sort (checked with `explain`).
- **Invariants:** never drop a unique, TTL, partial or sparse index here; none is on the list. The export and deletion of an account filter by `userId`, which the longer indexes serve.
- **Test:** integration: the suite passes and `mongo-plans.mjs --bad` shows no new scan.
- **Effort / priority:** S / P2, after PERF-034.

#### PERF-039 Hot reads build whole Mongoose documents to send a few fields

- **Where:** `nutrition/nutrition.service.ts:240` (every food), `:965` (every weigh-in), `:1146` (diary rows), `:1285`, `:1320` (recipes); `auth/auth.service.ts` `findById` behind `GET /auth/me`; `badges/badges.service.ts:87`; `fx/fx.module.ts:47`, `:126`; `common/owned-crud.service.ts:32` (money lists).
- **Evidence (measured, local):** 500 rows: 6.66 ms as documents turned into JSON, 2.30 ms with `lean()`, 1.51 ms with `lean()` and three fields. Reading the source: 508 reads are already lean (188 with a projection) and 161 are not.
- **Impact:** about 4 ms of local CPU per 500 rows, so roughly a quarter of a second on the free tier (estimated: 4 ms × 9 ÷ 0.15); the Food day reads that much. **Any hardware**, modest.
- **Fix:** add `.lean()` and a `.select()` of what the mapper uses to the nutrition, auth, badges and rates reads, with one shared `plain(row)` that does what `baseSchemaOptions.toJSON` does (`_id` → `id`, no `__v`). Leave `OwnedCrudService` as it is: subclasses override `serialize()`, and the money lists are short.
- **Invariants:** `lean()` skips schema defaults, so a field that relies on a default (`archived`, `active`) must be filled in by the mapper; never invent 0 for an optional money field (CLAUDE.md).
- **Test:** the existing nutrition and auth integration tests compare the same JSON.
- **Effort / priority:** M / P2.

#### PERF-040 The connection pool is left at 100 and starts empty

- **Where:** `apps/api/src/app/app.module.ts:59-65`.
- **Evidence (measured, local):** defaults: at most 100, at least 0. A start opens 29, mostly for the index commands. M0 and Flex allow 500 in all, and during a deploy two instances are connected.
- **Impact:** each new connection is a TLS handshake on 0.15 CPU, paid by whichever request needed it. A request storm can open up to 100. Small; **free tier** mostly.
- **Fix:** `maxPoolSize: 20, minPoolSize: 5`, and after PERF-034 measure again. Twenty is above what one process can keep busy (estimated from 32 operations a second in the worst burst); raise it with the hardware. Leave compression off: it would spend the CPU that is short to save bytes that are not.
- **Invariants:** none.
- **Test:** none; watch Atlas's connection chart after the change.
- **Effort / priority:** S / P2.

#### PERF-041 In the phone apps every new address costs an extra request first

- **Where:** `apps/api/src/app/configure-app.ts:51`; the apps call `life-portal.onrender.com` from `capacitor://localhost` (iOS) or `https://localhost` (Android) with an `Authorization` header, so the browser engine asks permission first (a preflight). The website does not: Vercel forwards `/api` on the same address.
- **Evidence (measured, local, `preflights.mjs` in Chromium, and a `WKWebView` on macOS for the iPhone's engine):** both engines send one preflight per distinct address, query string included, and none for the same address again; another header (`x-lp-act-as`) asks again. After 11 minutes WebKit asked for all of them again although the API allows 2 hours, so on an iPhone the permission lasts about 10 minutes (measured, macOS). A new browser profile asks for everything again, so a restarted app should too (estimated: not tried on a phone). An `OPTIONS` costs the API 0.10 ms of CPU against 1.33 ms for `GET /auth/me` (measured, local). One round trip to Render from Tbilisi is about 73 ms (measured).
- **Impact:** a cold start, and on an iPhone any return after 10 minutes, with 19 different addresses is about 19 extra requests and one more round trip before each answer; ten posts' engagement is ten more. On the free tier each also waits for a CPU slice. **Any hardware** for the round trip.
- **Fix:** fewer, stable addresses: PERF-025 and PERF-020 remove most of them; put volatile values in headers only when they are already allowed, never as a fresh query string per call. Part 3 decides whether the apps should send their reads through Capacitor's native HTTP, which has no preflights at all; that needs care with uploads, cancelling and the outbox.
- **Invariants:** CORS stays limited to `NATIVE_APP_ORIGINS` and the configured origins, with `credentials`.
- **Test:** `preflights.mjs` against the list of addresses the app opens with.
- **Effort / priority:** S / P1 (through PERF-025).

#### PERF-042 Private answers leave without a cache rule, and every answer is hashed

- **Where:** `apps/api/src/app/configure-app.ts` (no default); 23 API files set `no-store` themselves.
- **Evidence:** `/dashboard`, `/nutrition` and `/loans` answer with an `ETag` and no `Cache-Control` (measured, local). Through the website, Vercel then adds `public, max-age=0, must-revalidate` (measured, production, on `/health`, which has no rule of its own either). The browser may keep those answers on disk and must ask each time; Vercel's own cache did not keep it (`x-vercel-cache: MISS`).
- **Impact:** a privacy gap rather than a speed one: money and food answers may lie in a browser's disk cache, which this project forbids for the service worker. The hash is spent on every body, and a 304 saves bytes but none of the database work. **Any hardware.**
- **Fix:** in `configureApp`, before the routes, a middleware that sets `Cache-Control: private, no-store` on every `/api` answer; the routes that set their own value still win, because they set it later. Then `app.set('etag', false)`.
- **Invariants:** CLAUDE.md, "the service worker must never cache `/api`", in spirit. `GET /public/posts/:id/preview` and other public reads keep their own rule, if they have one: check each `@Public()` route for a header it relied on.
- **Test:** integration: a route with no header of its own answers `private, no-store`; a public one keeps its own.
- **Effort / priority:** S / P1.

#### PERF-043 Opening your own portal asks for all of it every 30 seconds

- **Where:** `apps/web/src/components/social.tsx:425-428` (`useSocialApi('/social/me?preview=…')`), also `apps/web/src/app/settings/profile/page.tsx:27`; `apps/web/src/lib/social-hooks.ts:8` (`refreshInterval: 30000`).
- **Evidence (measured, Render logs, 2026-12-12 06:12–06:22 UTC):** the full read repeats about every 35 s: 95 operations, median 5,845 ms.
- **Impact:** one person looking at their own portal uses the whole server for about 6 of every 35 seconds, and everybody else waits. 160 operations a minute. **Any hardware** for the waste; the waiting is **free tier**.
- **Fix:** no timer on the full read: refresh it when the portal comes into view, on pull-to-refresh and after the person's own changes. Part 3 confirms that nothing on the portal needs the timer (online dots come from the live socket) and does the same for `/social/profiles/:id`. PERF-012 makes the read itself smaller.
- **Invariants:** a blocked or private profile must disappear: it does at the next open, and the API checks on every read.
- **Test:** `ui-requests.mjs`: an idle minute on the portal sends no `/social/me` without `widgets=none`.
- **Effort / priority:** S / P0.

#### PERF-044 Small costs on every request

- **Where and fix:**
  - `auth/jwt.strategy.ts:32`: the secret is a string, so `jsonwebtoken` first tries to read it as a public key on every request: 24.6 µs against 5.1 µs with `createSecretKey(Buffer.from(secret))` (measured, local). Pass the key object there and at `live/live.ts:84`.
  - `live/live.ts:165-176`: each live event reads `users` to find out whether a receiver is a page. Keep "page id → managers" in memory for 60 s, dropped when managers change; or skip the read when no receiver and no page manager is connected.
  - `main.ts:15`: `rawBody: true` keeps a second copy of every body for three webhook routes. Harmless at today's sizes; leave it.
- **Impact:** well under 1 ms a request. **Any hardware**, very small.
- **Invariants:** live events never go to someone who is no longer a manager: drop the entry in the code that changes managers.
- **Test:** existing auth and live tests.
- **Effort / priority:** S / P3.

## 5. Coverage matrix

- **API routes:** [`routes.md`](routes.md), generated by `scripts/perf/route-matrix.mjs` from the
  source and [`route-verdicts.json`](route-verdicts.json). 549 routes in 40 modules; 41 have a
  verdict after part 1; 508 are `pending`. Routes mounted outside Nest (the MCP OAuth router) are
  not in the list and are part 4's.
- **Client request sources:** part 3. Part 1 measured Home only (cold start, refresh, idle minute):
  the lists are in PERF-025 and PERF-006.
- **Background sources (crons, intervals, fire-and-forget, live socket, startup):** part 4. Part 1
  saw two in the traces: `markDelivered` after message reads (PERF-023) and the sync-health
  counter after keyed writes (PERF-003).
- **Collections and indexes:** [`collections.md`](collections.md): 133 collections, 425 indexes, each
  with a verdict (PERF-037 adds seven and replaces one, PERF-038 drops 31). Seven collections were never touched by the
  integration suite, so their indexes were only read, not exercised. There is no `populate()`, no
  transaction and no change stream in the API.
- **Guards, interceptors, middleware (part 2), in the order they run:**

  | Step | Costs per request | Verdict |
  |---|---|---|
  | `requestTiming`, with the Mongoose debug hook | about 0.04 ms per operation (measured, local) | fine |
  | `requestMemo` (GET only) | nothing | PERF-002 (b) |
  | Web proxy check, CORS, JSON body, validation | under 0.2 ms together (measured, local: `/health` is 0.22 ms in all) | PERF-041, PERF-044 |
  | `JwtAuthGuard` | 1 operation | PERF-001, PERF-044 |
  | `ActingGuard` | nothing, unless acting as a page | fine |
  | `ModuleAccessGuard` | 2 operations | PERF-002 |
  | `IdempotencyInterceptor` | 3 operations on a keyed write | PERF-003 |
  | `RecordingExceptionFilter` | only on a 5xx, not awaited | fine |
  | Answer: JSON, `ETag` | one hash of the body | PERF-042 |

## 6. Fix plan

Written by the last part, when every finding is in. A provisional order from part 1, so work can
start on what is already certain:

0. The two upgrades (PERF-031, PERF-032): the owner's, no code. Then PERF-043 and PERF-033, each
   under a day.
1. The budget harness (section 3) and budgets at today's numbers.
2. Counting without building: PERF-022 step 1, PERF-024 (count), PERF-019, PERF-005. Small, no
   product decisions, large effect on every app open.
3. Workout hot path: PERF-004 steps 1–2, PERF-007, PERF-008, PERF-011, PERF-006.
4. Feeds: PERF-017 (privacy-sensitive: stronger model or human review), PERF-018, PERF-020.
5. Per-request floor: PERF-002, then PERF-001 (both need a `docs/DECISIONS.md` entry; PERF-001
   needs a security review).
6. Database: PERF-037, PERF-034, then PERF-038; PERF-042 (privacy) at any time.
7. Home and portal: PERF-013, PERF-014, PERF-010, PERF-012, PERF-015, PERF-025.

## 7. Refuted and rejected

- **"The boot log shows the database is 0.7–1.8 s away."** Refuted: the same line prints 300 ms
  against a local Mongo (PERF-028).
- **"`GET /social/me` on Home is the 66–95 query read."** Not on Home: Home asks for
  `?preview=normal&widgets=none`, which is 5 operations. The expensive form is the profile and
  portal (51 here).
- **"Local times show the API is fast enough."** Rejected as evidence: a laptop core is not 0.15
  of a shared one, and the database is on the same machine. Only counts, bytes, CPU and the 45 ms
  emulation are used from the local runs.
- **A stored "records" collection for training bests.** Rejected for now: principle 3 forbids
  persisting derived values, and the projection plus the in-memory cache (PERF-004) reach the
  target without it.
- **"Each query takes 45 ms because the database is far."** Refuted: 3–7 ms (PERF-031). Moving
  Atlas or Render to another region would buy nothing.
- **"`users {kind, createdBy}`, `ai_settings`, `team_counters` and the exercise seeder miss an
  index."** Refuted: the scans in the log happened on databases a second old, before their indexes
  were built. On a normal start the seeder is one count; only a new catalogue version rewrites its
  888 rows.
- **Compression in the API.** Rejected: Cloudflare and Vercel already compress with brotli.
- **`NODE_COMPILE_CACHE` for a faster start.** Rejected: about 5% (measured, local).
- **Compressing the database connection.** Rejected: it spends CPU, which is short, on bytes, which
  are not.
- **Skipping the idempotency claim for writes that carry their own id.** Rejected: the phone relies
  on getting the first answer back, not only on the write happening once.
- **`lean()` everywhere.** Rejected: 161 reads are left, most of them on cold routes. PERF-039 names
  the hot ones.
