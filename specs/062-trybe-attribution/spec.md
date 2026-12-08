# Feature Specification: Creator join page and Trybe attribution

**Feature Branch**: `claude/eloquent-fermat-cz2s4d` (main)

**Created**: 2026-12-08

**Status**: Built (LP-287)

**Input**: Owner, 2026-12-08. Creators we work with through Trybe link to LifePortal and are paid a
commission on the Plus subscriptions of the people they send (the rate, e.g. 20% for 12 months, is
set in the Trybe program; Trybe pays the creators). Trybe's guide "Trybe Pixel and Orders API"
(help centre, 2026-12-01): a client-side pixel and a server-side Orders API. Consent comes first
(spec 061, LP-290).

## Goal

A creator's link (`https://lifeportal.one/join?trybe=<id>`) leads to a page whose first action is
creating an account. With marketing consent, Trybe's pixel records a visitor ID tied to the link;
the account keeps it; every Plus payment and refund of that account for 12 months is reported to
Trybe from the server, so the creator is credited even when the person pays later in the iPhone app.

## Decisions (owner)

1. **`/join`**: a public page (signed out or in, never inside the portal shell). A few lines on
   the app (food from a photo, workouts from a plan, an AI coach; Plus starts with a 7-day free
   trial) and the sign-up form (email with its code, Google, Apple: the same `SignupForm` as
   `/register`). No App Store link before sign-up: an account made in the app could not carry the
   visitor ID. After sign-up, or already signed in: "Get the iPhone app" (`APP_STORE_URL`,
   `NEXT_PUBLIC_APP_STORE_URL`; a placeholder until the App Store page is live) and "Continue on
   the web" (a full page load). The query (`trybe=…`) stays on the address until the pixel has
   read it: consent and sign-up happen on the page, with no redirect in between.
2. **The pixel** (Trybe's snippet, written as code: platform `CUSTOM`, auto-tracking off, script
   from `https://track.lifeportal.one/pixel.js`) loads only through `onMarketingConsent()`, only on
   `/`, `/login`, `/register`, `/pricing` and `/join`, only signed out, never in the native apps.
   Pixel code and store id are public (`NEXT_PUBLIC_TRYBE_PIXEL_CODE`, `NEXT_PUBLIC_TRYBE_STORE_ID`,
   with our values as defaults). CSP: script from `track.lifeportal.one`; connections to it and to
   `prod-trybe-platform-6mi3j.ondigitalocean.app`. A loaded pixel cannot be unloaded, so the page
   reloads when it must stop: consent withdrawn, or the visitor moves into the signed-in app.
   Withdrawal deletes `ugc_vid` and `ugc_vid_<storeId>`.
3. **The visitor ID at sign-up**: `window.trybe.getVisitorId()`, else the `ugc_vid_<storeId>` /
   `ugc_vid` cookie, only with marketing consent. Sent with `POST /auth/register` (kept on the
   sign-up row) and `/auth/register/confirm`, and with `/auth/google/complete-signup` (Google and
   Apple; the ID waits in the tab's session storage, `lp.trybe.vid`, while the person is at Google
   or Apple). The API keeps it only if it looks like one (`cleanTrybeVid`: 8–100 of
   `A-Z a-z 0-9 . _ : -`, starting with a letter or digit); anything else is dropped, never a
   refusal. Stored as `users.attribution = { trybeVid, at }` at creation only: an existing account
   is never re-attributed. `select: false` and dropped by `toJSON`: in no response, ever.
4. **Orders**: whenever the server records a Plus payment it already hears about, for an account
   with a visitor ID and within 12 months of its first reported Plus payment, an order is queued:
   `orderId` = the provider's own id for the charge (Paddle transaction `txn_…`; the store's
   transaction id from RevenueCat), `value` = the gross paid, in the currency charged, `vid`,
   `orderTime`. **No email** (owner). Sources: Paddle's signed `transaction.paid` /
   `transaction.completed` for a subscription (first payment and renewals); RevenueCat's
   `INITIAL_PURCHASE` / `RENEWAL` from the App Store or Play with the Plus entitlement. A free
   trial's start pays nothing and is not sent; its first charge is. Sandbox purchases never.
5. **Refunds**: Paddle's approved refund or chargeback (`adjustment.*`) and RevenueCat's
   `CANCELLATION` with `cancel_reason: CUSTOMER_SUPPORT`, on an order we queued, queue a refund
   `{ orderId, refundId (the adjustment id / the event id), amount, currency }`.
6. **A top-up of coach credits is not Plus** and is never sent (the commission is on subscriptions).
7. **Never in the way of a payment**: the webhooks only queue (`TrybeService.queueOrder` /
   `queueRefund`, which never throw). A schedule (every 2 minutes) sends: 2xx done; 409 on an
   order = already there, done; 429 waits for `Retry-After`; 5xx, no answer, and 404 on a refund
   retry with backoff (1 min doubling, at most 6 h, 25 tries); 403 = bad key: logged once, nothing
   more sent until a restart; other 4xx rejected and logged. Nothing is sent while
   `TRYBE_ORDERS_API_KEY` is unset (logged once at boot); rows wait and go once it is set.

## Data

- `users.attribution` `{ trybeVid, at }` (optional, `select: false`).
- `signup_codes.trybeVid` (optional, until the code is used; 30 minutes at most).
- `trybe_orders` (owned by `userId`, deleted with the account, not exported): `kind`
  (`order` | `refund`), `provider`, `orderId`, `refundId` (`''` for an order), `amountCents` (minor
  units of `currency`), `currency`, `vid`, `orderTime` (ISO), `status` (`pending` | `sent` |
  `rejected` | `failed`), `attempts`, `nextAt` (ISO), `lastStatus`. Unique on
  `kind + orderId + refundId`, so a repeated webhook is the same row. The API key is never stored.

## Endpoints

No new route. `trybeVid` (optional string) on `POST /auth/register`, `/auth/register/confirm` and
`/auth/google/complete-signup`. The Paddle and RevenueCat webhooks queue as above.

## Privacy

Privacy policy section 3 and section 6 (Trybe): with consent, the pixel's visitor ID; if an account
is then made, the ID is kept on it, and for the first 12 months of Plus payments Trybe is told the
amount, currency and time of each payment and refund, with that ID: never name, email, account or
health data. `LEGAL_VERSION` 2026-12-28. `docs/PLATFORMS.md` lists Trybe.

## Tests

- `apps/api/src/billing/trybe-rules.spec.ts`: the visitor ID check, the 12-month window, no vid →
  nothing, top-ups / sandbox / zero excluded, retries, 409 and 403, the providers' events.
- `apps/web/src/lib/trybe.spec.ts`: public pages only, consent-gated load, vid only with consent,
  cookies cleared on withdrawal.
- `integration/trybe.integration.ts`: sign-up keeps a good vid (not in `/auth/me`) and drops a bad
  one; Paddle payment → one order, sent without email; refund; top-up and unattributed account send
  nothing; RevenueCat trial start / renewal / credits; 503 then 409; nothing without the key;
  deletion removes the queue.
- `e2e/join.spec.ts`: `/join` shows the sign-up first and no App Store link; after sign-up it shows
  "Get the iPhone app" and "Continue on the web", in light and dark.
