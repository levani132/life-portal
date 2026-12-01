# Billing: Plus on the web through Paddle (or Stripe) (LP-69)

**Paddle is the provider** (owner, 2026-12-01): Stripe would need a US company (Stripe Atlas,
$500), while Paddle sells as the merchant of record to an Individual Entrepreneur in Georgia.
When Paddle's keys are set it wins; the Stripe code below stays, off, for a US company later.
Rows record their `provider`, so both can run side by side during a move.

What Plus gives beyond the AI allowances (`docs/modules/ai.md`): ten pages instead of three
(`docs/modules/pages.md`) and the handwritten "Plus" on the header's wordmark (`Wordmark plus`,
LP-89), and being able to ask for the verified mark (`docs/modules/verification.md`, LP-90).
`/pricing` lists all of it.

## Paddle

### What the webhook believes (LP-98)

Three rules, each closing a way to have Plus without paying. Do not loosen them.

- **Whose subscription it is.** A subscription the row already holds is its owner's. A new one
  is adopted only when its `custom_data` carries the server's tag for an account
  (`accountTag`: an HMAC of the account id under `JWT_SECRET`, put there by
  `createTransaction`). Anyone holding the public client token can open a checkout with any
  `custom_data`, and with any customer's email, so neither the id nor the Paddle customer is
  proof. A subscription that is not paying never replaces the one that is.
- **Past due is three days, not thirty.** `plusUntil()`: paid up, Plus lasts to the period's
  end; `past_due`, to `PAST_DUE_GRACE_DAYS` after the unpaid period began. Paddle keeps retrying
  the card for up to 30 days, and a recovered payment makes the subscription `active` and Plus
  whole again. Before this, a card that passed the free week's check and then had no money
  bought a month of Plus.
- **Money back ends it.** `adjustment.created` / `adjustment.updated`: a refund Paddle has
  `approved` for the payment's whole amount, or a chargeback, cancels the subscription
  immediately (`moneyReturned`). A partial refund changes nothing. A refund alone does not
  cancel anything in Paddle.

### Two accounts: live for everyone, the sandbox for the team (LP-94)

Owner, 2026-12-01. `AppConfig.paddle` is the live account, `AppConfig.paddleSandbox` the sandbox
(`paddleConfigs()`): `PADDLE_LIVE_*` and `PADDLE_SANDBOX_*`, the same seven names each. The first
names (`PADDLE_*`, with `PADDLE_SANDBOX=true` meaning the sandbox) still work and fill whichever
account has no names of its own, so what was set before LP-94 is the sandbox without renaming.

- **Who pays where** is `billingEnvironment()`, asked on the server for every call
  (`BillingService.environmentFor`): everyone pays through live; the developer and the team
  (`AccessService.isTeam`) use the sandbox when it is set up, unless they chose real payments for
  themselves (`users.billingLive`, `POST /billing/environment { live }`, shown as a small line
  under the Plus card). With only the sandbox set up, nobody outside the team can pay: for them
  payments are off, and the free week is the one without a card.
- **A sandbox payment never gives Plus to anyone outside the team.** Both accounts post to the
  same webhook with their own secrets; the secret that verifies says which sent it
  (`PaddleGateway.verify`), the subscription is re-read from that account, and `syncPaddle`
  ignores a sandbox subscription for an account that is not in the team. Do not loosen this: in
  the sandbox a test card buys Plus for nothing.
- `billing_customers.environment` records which account a customer and subscription live in, so
  the portal, "Keep Plus" and cancelling before deletion go to the right one. Rows from before
  LP-94 have none and are the sandbox where there is one. A row holds one subscription: a tester
  who switches account cancels the old one first.
- `GET /billing` carries `tester: { environment, canSwitch }` for the team only, and
  `paddle.customerId` (the person's Paddle customer in that account) for Paddle Retain
  (`pwCustomer` in `Paddle.Initialize`).

`apps/api/src/billing/paddle.ts` (`PaddleGateway`, plain HTTP; `verifyPaddleSignature`, tested).

1. **Get Plus** (`POST /billing/checkout { currency, interval? }`, `interval` `month` (default)
   or `year`, LP-91) makes a Paddle transaction on the server
   with `custom_data.userId` (never from the browser) and the person's Paddle customer when they
   had one; it returns `{ transactionId }`. The web loads Paddle.js (`lib/paddle.ts`, only on the
   tap) with the public client token and opens the overlay checkout; Paddle returns to
   `/settings/ai-usage?checkout=done`, which only polls: it shows the welcome (`PlusWelcome`,
   LP-88) once the server says Plus is on, with the person's own allowance, and leads home.
   **The free week** (owner, 2026-12-01; LP-87): `{ currency, trial: true }` puts a trial of
   `trialDays` (AI settings) in front of the same price, with `requires_payment_method`: Paddle
   takes the card, charges nothing, and bills the first month when the week ends unless the person
   cancelled. Paddle keeps a trial on a price, so the gateway reads the catalogue price and sends
   a copy with `trial_period` added (a custom price): one catalogue price per currency, no extra
   env values. 400 `TRIAL_USED` once the account's free week is used; without `trial` the first
   month is charged at once, which stays open to everyone. The week counts as used when the
   webhook first reports `trialing` (`AiCoreService.markTrialUsed`), not when the checkout opens,
   so an abandoned checkout costs nobody their trial. While payments are set up,
   `POST /ai/plan/trial` (the week without a card) answers 400 `TRIAL_NEEDS_CARD`.
2. **Webhook** `POST /billing/paddle-webhook` (`@TokenAuth()`): `Paddle-Signature: ts=…;h1=…`, HMAC
   SHA-256 of `ts:raw body` with the destination's secret, at most 5 minutes old. `subscription.*`
   and `transaction.*` events re-read the subscription from Paddle; Plus is on while `active`,
   `trialing` or `past_due`, until `current_billing_period.ends_at`; a scheduled cancel shows as
   "ends on". The account comes from the stored customer, else `custom_data.userId`, and must exist.
   **Keep Plus** (`POST /billing/keep`, LP-92): for a subscription that was cancelled and has not
   ended yet, removes the scheduled cancel at Paddle (`PATCH /subscriptions/:id
   { scheduled_change: null }`) and follows its answer; nothing is charged, it renews on the day
   it would have ended. 404 without a subscription, 409 `NOT_ENDING` when it is not set to end.
   One that has ended cannot be brought back: that is a new purchase.
3. **Manage subscription** (Menu → AI this month) opens Paddle's customer portal (a portal
   session for the customer): card, receipts, cancelling. That is the one place to cancel, and the
   trial's terms name it before the person starts; do not move it deeper or hide it.
4. **Deleting the account** cancels the subscription immediately first.
5. Net revenue for the economics page: 5% + 50¢ (`netRevenueCents('paddle')`).

The CSP allows `https://*.paddle.com` for network and images and Paddle's checkout frames
(`buy.paddle.com`, `sandbox-buy.paddle.com`); the script itself is loaded by ours under
`'strict-dynamic'`. `/pricing` is the public price list and `/terms` section 7 names Paddle as
reseller, as Paddle's review requires. `/refunds` (LP-95) restates section 7 on a page of its
own, and the sign-in page (`components/landing.tsx`) says what the app is and links to all of
them and to the support address: what a reviewer sees first. Change `/refunds` with section 7.

### Setting up Paddle (owner)

1. Sign up at paddle.com as an Individual (the IE's registered name); the sandbox account
   (sandbox-vendors.paddle.com) works at once, live needs Paddle's review of lifeportal.one.
2. In the sandbox first: **Catalog → Products**: "LifePortal Plus", with four recurring prices
   (owner, 2026-12-01; LP-91): monthly USD 11.99 and EUR 11.99, yearly USD 79.99 and EUR 79.99,
   all with tax mode **inclusive** (`tax_mode: internal`): the price shown is the price paid,
   and Paddle takes the buyer's VAT or sales tax out of it. Keep `/pricing`, Terms section 7
   and the four prices in Menu → AI settings equal to them. The app shows what Paddle charges
   (`PaddleGateway.priceCents`, read from Paddle and kept ten minutes, LP-93); the settings'
   figures are the fallback when Paddle cannot be asked, and what the economics page uses.
3. **Checkout → Checkout settings**: default payment link `https://lifeportal.one/settings/ai-usage`;
   add `lifeportal.one` to the approved domains.
4. **Developer tools → Authentication**: an API key (server) and a client-side token.
5. **Developer tools → Notifications**: a destination `https://life-portal.onrender.com/api/billing/paddle-webhook`
   with `subscription.created`, `subscription.updated`, `subscription.activated`,
   `subscription.canceled`, `subscription.past_due`, `transaction.completed`,
   `adjustment.created`, `adjustment.updated` (refunds and chargebacks, LP-98); copy its secret key.
6. On Render: `PADDLE_API_KEY`, `PADDLE_WEBHOOK_SECRET`, `PADDLE_CLIENT_TOKEN`,
   `PADDLE_PRICE_PLUS_USD`, `PADDLE_PRICE_PLUS_EUR`, the yearly `PADDLE_PRICE_PLUS_YEAR_USD` and
   `PADDLE_PRICE_PLUS_YEAR_EUR` (optional: without them Plus is monthly only), and
   `PADDLE_SANDBOX=true` while testing.
7. Test: Menu → AI this month → Get Plus, card `4242 4242 4242 4242`, any future date, CVC 100.
8. Live: the same in the live account, without `PADDLE_SANDBOX`.

## Stripe (off; for a US company later)

`apps/api/src/billing/billing.ts` (`BillingModule`), web `components/plus-purchase.tsx` on Menu →
AI this month. Off until Stripe's keys are set (`stripeConfig()`: all or nothing, refuses to boot
half-configured). Decisions: `docs/DECISIONS.md` (2026-11-30, payments; and LP-69).

## How it works

1. **Get Plus** (`POST /billing/checkout { currency }`) makes the person's Stripe customer once
   (email, name, `metadata.userId`) and a Checkout Session: subscription mode, the configured price
   for the currency, `client_reference_id` and `subscription_data.metadata.userId` = the account,
   promotion codes allowed, Stripe Tax when `STRIPE_AUTOMATIC_TAX=true`. Refused with 409
   `ALREADY_SUBSCRIBED` while a subscription is active, trialing or past due.
2. Back from Checkout (`?checkout=done`) the page only says thanks and polls: **the browser never
   turns Plus on.**
3. **The webhook** (`POST /billing/stripe-webhook`, `@TokenAuth()`, checked with Stripe's
   signature over the raw body) takes `checkout.session.completed`, `customer.subscription.*` and
   `invoice.*`, re-reads the subscription from Stripe (so order and repeats do not matter) and
   calls `AiCoreService.setPaidPlus(userId, 'stripe', paid, until)`: paid while `active`,
   `trialing` or `past_due` (Stripe retries the card), until the item's `current_period_end`.
   `effectiveTier()` drops Plus by itself once `until` passes.
4. **Manage subscription** (`POST /billing/portal`) opens Stripe's customer portal: card,
   invoices, cancel. A cancelled subscription keeps Plus to the end of the period.
5. **Deleting the account** cancels the subscription first (`cancelForDeletion`); if Stripe
   cannot be reached nothing is deleted and the person is asked to try again.

`GET /billing` → `BillingStatus`: whether it is available, the monthly price per offered currency
and, where a yearly price is configured, the yearly one (`yearPrices`; the display prices from AI
settings, `plusPriceCents` and `plusYearPriceCents`; Stripe's price is what is charged, keep them
equal) and the subscription's state. All routes `@AsPerson`: a page has no plan.

## Collection

`billing_customers` (owned): `userId`, `customerId`, `subscriptionId`, `status`, `until`,
`endsAtPeriodEnd`, `currency`, `interval` (`month` or `year`, from the subscription's billing
cycle; absent before LP-91). No card data ever reaches the API.

## Setting it up (owner)

1. In Stripe (live mode, once the US company exists): a product "LifePortal Plus" with a monthly
   price in USD and one in EUR.
2. A webhook endpoint `https://life-portal.onrender.com/api/billing/stripe-webhook` with
   `checkout.session.completed`, `customer.subscription.created/updated/deleted`,
   `invoice.paid`, `invoice.payment_failed`.
3. On Render: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PLUS_USD`,
   `STRIPE_PRICE_PLUS_EUR`, and `STRIPE_AUTOMATIC_TAX=true` once Stripe Tax registrations exist.
4. Customer portal settings in Stripe: allow cancelling and updating the card.
5. Terms (`/terms`) need a section on paid plans (price, renewal, cancelling, refunds and the EU
   right of withdrawal) before the first sale.

## The native apps: RevenueCat (LP-71, server side)

`POST /billing/revenuecat-webhook` (`@TokenAuth()`), checked against `REVENUECAT_WEBHOOK_AUTH`
(the exact `Authorization` value set in RevenueCat's dashboard; timing-safe). Off (404) without it.
The apps must log in to RevenueCat with the account id as `app_user_id`.

- Only events for the Plus entitlement (`REVENUECAT_ENTITLEMENT`, default `plus`) from the App
  Store or Google Play, for an account that exists.
- `INITIAL_PURCHASE`, `RENEWAL`, `UNCANCELLATION`, `PRODUCT_CHANGE`, `CANCELLATION`,
  `BILLING_ISSUE`, … → `setPaidPlus(apple|google, true, until = expiration)`: a cancelled
  subscription keeps Plus to its expiry. `EXPIRATION` → off. Sandbox purchases count (App Review
  buys in the sandbox).
- `setPaidPlus(…, false)` only ends Plus from the same source: a Stripe subscription ending never
  ends App Store Plus, and the other way round.

Not built yet: the apps themselves (LP-70) and their purchase screens (LP-71's client side).
