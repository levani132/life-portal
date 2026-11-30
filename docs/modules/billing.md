# Billing: Plus on the web through Stripe (LP-69)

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

`GET /billing` → `BillingStatus`: whether it is available, the price per offered currency (the
display price from AI settings, `plusPriceCents`; Stripe's price is what is charged, keep them
equal) and the subscription's state. All routes `@AsPerson`: a page has no plan.

## Collection

`billing_customers` (owned): `userId`, `customerId`, `subscriptionId`, `status`, `until`,
`endsAtPeriodEnd`, `currency`. No card data ever reaches the API.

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
