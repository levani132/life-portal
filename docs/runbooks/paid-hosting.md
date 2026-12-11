# Paid hosting before 1 January (LP-50)

The move from the free tiers to paid plans, written so each step can be done and checked on its
own. **Every step changes a service, a plan or a variable: the owner approves each one first**
(owner, 2026-12-09). Nothing here needs a secret in the repo.

## Why

| Today | Problem |
|---|---|
| Web on **Vercel Hobby** | Hobby is for non-commercial use, and Plus has been on sale since about 1 December. |
| API on **Render Free** (since 2026-12-09, as planned in `docs/PLATFORMS.md`) | Sleeps after 15 minutes without outside traffic unless the pinger reaches it, and Render may restart it at any time. While it sleeps, `@Cron` work (assistant actions, the Trybe sender, hourly jobs) does not run. 0.1–0.15 CPU makes photo cleaning and hashing slow. |
| Live Render service has **no health check** (`healthCheckPath` empty, though `render.yaml` says `/api/health`) | A deploy can take traffic before the new instance has connected to Mongo. |
| Database on **Atlas M0** | 512 MB cap, shared, and no backups we control. The biggest real risk for paying users' health data. |

## The target (same three providers, upgraded in place)

| Piece | Plan | About, monthly |
|---|---|---|
| Web | Vercel **Pro**, one seat, spend cap set | $20 |
| API | Render **Starter** `0.5c-512mb`, health check `/api/health` | $7 |
| Database | Atlas **Flex** (or **M10** if the data is already near 512 MB) | Flex $8–30 · M10 $60–75 |
| Total | | **$35–57** (M10: about $90–100) |

Check each price on the provider's own page before buying.

When to move up a tier:
- Render **Standard** ($25) when memory stays above about 70% (360 MB).
- Atlas **M10** when data passes about 3 GB of Flex's 5 GB, Flex's operation limit is hit, or
  point-in-time restore is wanted.
- **A second API instance only after the cron jobs take a lock.** Every `@Cron` runs on every
  instance, so the Trybe sender and scheduled actions would run twice.

## Steps

### 0. Read the numbers (owner, read only)

From Atlas → the cluster:
- cloud provider and region;
- **Data size** and **Storage size** (Metrics, or Collections → the database);
- peak operations per second over the last week.

These decide Flex or M10, and the region the upgrade must keep. Record the region in
`docs/PLATFORMS.md`.

Read on 2026-12-11: AWS, one region, MongoDB 8.0, **29.84 MB of 512 MB (6%)**, backups **off**
(M0 has none). One start-up ping from the API measured 1.3 ms, so the cluster is near Render
Frankfurt. At this size **Flex** is enough. The reason to leave M0 is backups and its throttled
shared tier, not space: the slow refresh in LP-325 is time spent waiting on the database.

### 1. Vercel Hobby → Pro

1. Vercel → the team → Settings → Billing → upgrade to Pro. Same project, same domains, same
   DNS; no redeploy.
2. Settings → Billing → Spend Management: cap at about $50, with alerts.
3. Check: `https://lifeportal.one` loads, signing in works.

No downtime. Reversible from the dashboard.

### 2. Render: health check, then Starter

1. Render → `life-portal` → Settings → Health Check Path: `/api/health`. The next deploy waits
   for a healthy instance before switching traffic.
2. Settings → Instance Type: **Starter**. A zero-downtime redeploy.
3. Check over the next day:
   - Render → Events shows no `server_failed`;
   - memory in Metrics stays under about 360 MB;
   - an assistant scheduled action and the Trybe sender ran on time.
4. Keep the pinger at a low rate as an uptime alert only; it no longer keeps anything awake.

Reversible from the dashboard.

### 3. Atlas M0 → Flex (or M10)

**There is no way back from this step.** Atlas cannot return a paid cluster to M0.

1. Pick the quietest hour (about 04:00 Tbilisi).
2. Take a `mongodump` of the cluster to an encrypted disk, never into this repository. Delete
   it within 7 days, as the privacy page promises no copy of our own.
3. Atlas → the cluster → Edit configuration → Flex (or M10), **same provider and region**.
4. Atlas warns of a short unavailability when leaving the free tier. During it:
   - training, food and social writes wait in the device's outbox and replay;
   - Paddle and RevenueCat retry their webhooks;
   - **a bank message from a Shortcut that gets a 5xx is lost.** Avoid card payments during
     the window, or check Money → the spending queue afterwards.
5. Compare the connection string with `MONGODB_URI` on Render (by host name only, never pasted
   anywhere). If it changed, updating `MONGODB_URI` is a variable change: approve it first.
6. Check:
   - sign in, log a food, open a workout;
   - a Paddle webhook arrives (Paddle → Notifications → the latest event delivered);
   - a figure you expect to be non-zero is non-zero.
7. **Backups:**
   - Flex: daily snapshots are built in. Check their retention against section 5 below.
   - M10: set the backup policy to daily for 7 days and weekly for 4 weeks. The default keeps
     monthly snapshots for about a year, which the privacy page does not allow.
8. **Restore drill:** restore the latest snapshot into a temporary cluster, check that a few
   collections have their counts, then delete the temporary cluster. This is what proves the
   backups work.

### 4. The repository (one commit naming LP-50)

- `render.yaml`: `plan: starter` (the health check is already there).
- `docs/PLATFORMS.md`: Render and Atlas rows with the new plans and the Atlas region; the
  pinger's role; "Last reviewed".
- `docs/ROADMAP.md` and `apps/api/src/roadmap/roadmap.data.ts`: Tier 0 → Tier 1, close the
  LP-50 gap.
- `CLAUDE.md`: the "always awake" note no longer depends on the pinger.
- `docs/DECISIONS.md`: why these plans and not a move to another provider.

## 5. Privacy page and `LEGAL_VERSION`

No text change and no bump are needed **if** these hold:
- The privacy page (section 8) says "Backups made by our database provider expire on its
  schedule, within weeks" and that we keep no copy. So:
  - backup retention stays in weeks (step 3.7);
  - the step-3.2 dump is deleted within 7 days.
- No new provider, and no data moving outside the European Union or the United States.
  Section 6 names no regions, so a region inside those needs no edit.

Anything else (a new host, an off-site dump we keep, a retention of months) means editing the
page and bumping `LEGAL_VERSION` in the same change.

## Not chosen before 1 January

- **Azure-centred mix** (`docs/hosting-cost-comparison.md`) and **Hetzner**: $10–20 a month
  cheaper, but a new provider means a privacy-page rewrite, every person agreeing again, and
  about two days of work before the deadline.
- **Two API instances**: see the cron lock above.
