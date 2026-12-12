import { createHash } from 'node:crypto';

/**
 * LP-287 (spec 062): the rules for crediting creators through Trybe, pure so they are tested on
 * their own. The service (`trybe.ts`) only reads, writes and sends what these decide.
 *
 * - A visitor ID is kept only when it looks like one: short, opaque, plain characters.
 * - A payment is an order for Trybe only when it is a real Plus payment (not the sandbox, not a
 *   free week at zero, not a coach-credit top-up), for an account that came with a visitor ID,
 *   and within 12 months of that account's first Plus payment.
 * - Retries follow Trybe's answers: 409 on an order means it already has it; 429, 5xx and no
 *   answer are tried again later; 403 is a bad key and stops everything until a restart.
 */

/** What a visitor ID may look like: Trybe's are UUIDs; a little room either side, nothing else. */
export const TRYBE_VID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,99}$/;

/** The visitor ID as kept, or undefined for anything that is not one. */
export function cleanTrybeVid(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const vid = value.trim();
  return TRYBE_VID_PATTERN.test(vid) ? vid : undefined;
}

/**
 * LP-331: what a creator link's code may look like. `?trybe=<code>` names one approved submission
 * (a video); Trybe's are 8 characters. A little room either side, plain characters only.
 */
export const TRYBE_CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{3,31}$/;

/** The link's code as kept, or undefined for anything that is not one. */
export function cleanTrybeCode(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const code = value.trim();
  return TRYBE_CODE_PATTERN.test(code) ? code : undefined;
}

/** A remembered click on a creator link: the code and when (ISO 8601). */
export interface TrybeClick {
  code: string;
  clickedAt: string;
  /** LP-355: the click came through the creator's bio link (`/c/<name>` → `/join?…&via=bio`). */
  via?: 'bio';
}

/** LP-355: the only `via` a click may carry. */
export const cleanTrybeVia = (value: unknown): 'bio' | undefined => (value === 'bio' ? 'bio' : undefined);

/**
 * LP-331: the click a browser sent with a sign-up, as kept. The time is the browser's, so it is
 * never later than `now` (the account's creation) and never more than a year before it; a time
 * that cannot be read is `now`. No code, no click.
 */
export function cleanTrybeClick(code: unknown, clickedAt: unknown, now: Date, via?: unknown): TrybeClick | undefined {
  const clean = cleanTrybeCode(code);
  if (!clean) return undefined;
  const parsed = typeof clickedAt === 'string' && clickedAt.length <= 40 ? Date.parse(clickedAt) : NaN;
  const earliest = now.getTime() - 366 * 86_400_000;
  const at = Number.isFinite(parsed) ? Math.min(Math.max(parsed, earliest), now.getTime()) : now.getTime();
  return { code: clean, clickedAt: new Date(at).toISOString(), ...(cleanTrybeVia(via) ? { via: 'bio' as const } : {}) };
}

/** Of two clicks, the later one: Trybe credits the last click, and so do we. */
export function latestClick(a: TrybeClick | undefined, b: TrybeClick | undefined): TrybeClick | undefined {
  if (!a) return b;
  if (!b) return a;
  return Date.parse(b.clickedAt) > Date.parse(a.clickedAt) ? b : a;
}

/** How long after the first Plus payment payments are still reported (the creator's commission). */
export const TRYBE_WINDOW_MONTHS = 12;

/** The moment the window closes for an account whose first Plus payment was at `firstPaidAt` (ISO). */
export function windowEnd(firstPaidAt: string): string {
  const end = new Date(firstPaidAt);
  end.setUTCMonth(end.getUTCMonth() + TRYBE_WINDOW_MONTHS);
  return end.toISOString();
}

/** Digits after the decimal point in a currency (JPY 0, USD 2, KWD 3). */
export function minorDigits(currency: string): number {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency: currency.toUpperCase() }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

/** An amount like 11.99 as whole minor units (1199), in its currency. */
export function toMinor(amount: number, currency: string): number {
  return Math.round(Math.abs(amount) * 10 ** minorDigits(currency));
}

/** Whole minor units back to the decimal amount Trybe's API takes. */
export function fromMinor(cents: number, currency: string): number {
  const digits = minorDigits(currency);
  return Number((cents / 10 ** digits).toFixed(digits));
}

/** A payment, as a provider reported it, before the rules are applied. */
export interface PaymentFact {
  provider: 'paddle' | 'apple' | 'google';
  /** The provider's own id for this charge: stable, so a retried webhook is the same order. */
  orderId: string;
  /** What was paid, gross, in minor units of `currency`. */
  amountCents: number;
  /** ISO 4217, upper case. */
  currency: string;
  /** When it was paid (ISO 8601). */
  orderTime: string;
  sandbox: boolean;
  /** A Plus subscription payment, as opposed to a top-up of coach credits (never reported). */
  plus: boolean;
}

export type OrderDecision = { send: true } | { send: false; why: 'sandbox' | 'not-plus' | 'nothing-paid' | 'no-vid' | 'bad-currency' | 'window-closed' };

/**
 * Whether a payment becomes an order for Trybe. `firstPaidAt` is the account's earliest order
 * already queued, if any; a payment earlier than it (a late webhook) starts the window itself.
 */
export function orderDecision(fact: PaymentFact, vid: string | undefined, firstPaidAt: string | undefined): OrderDecision {
  const kind = paymentKind(fact);
  if (kind) return kind;
  if (!cleanTrybeVid(vid)) return { send: false, why: 'no-vid' };
  return inWindow(fact, firstPaidAt);
}

/** A real, paid Plus payment in a currency we can read, or why not. */
function paymentKind(fact: PaymentFact): OrderDecision | undefined {
  if (fact.sandbox) return { send: false, why: 'sandbox' };
  if (!fact.plus) return { send: false, why: 'not-plus' };
  if (!Number.isInteger(fact.amountCents) || fact.amountCents <= 0) return { send: false, why: 'nothing-paid' };
  if (!/^[A-Z]{3}$/.test(fact.currency)) return { send: false, why: 'bad-currency' };
  return undefined;
}

function inWindow(fact: PaymentFact, firstPaidAt: string | undefined): OrderDecision {
  const first = firstPaidAt && firstPaidAt < fact.orderTime ? firstPaidAt : fact.orderTime;
  if (fact.orderTime >= windowEnd(first)) return { send: false, why: 'window-closed' };
  return { send: true };
}

/**
 * LP-341: whether a payment of an account that came through a creator link but has no visitor ID
 * (marketing cookies declined) is kept for the creator's Manual Bonus (`code_payments`). The same
 * rules as an order for Trybe, without the visitor ID: Trybe never hears of it. `send` here means
 * "keep", never "send to Trybe".
 */
export function codePaymentDecision(fact: PaymentFact, firstPaidAt: string | undefined): OrderDecision {
  return paymentKind(fact) ?? inWindow(fact, firstPaidAt);
}

/**
 * LP-341: the id a `code_payments` payment or refund has in a Manual Bonus (`paymentIds`): stable
 * (the same charge is always the same id), never a Mongo id, so it can never collide with a
 * `trybe_orders` row id, and it names no provider id or account.
 */
export function codePaymentId(provider: string, orderId: string, refundId = ''): string {
  return `nv_${createHash('sha256').update(`${provider}\u0000${orderId}\u0000${refundId}`).digest('hex').slice(0, 32)}`;
}

/** A payment id a bonus may cover: a `trybe_orders` row id, or a `code_payments` id (LP-341). */
export const BONUS_PAYMENT_ID_PATTERN = /^(?:[a-f0-9]{24}|nv_[a-f0-9]{32})$/;

/** What a send's answer means for the row. */
export type SendOutcome =
  | { status: 'sent' }
  | { status: 'pending'; nextAt: string }
  | { status: 'rejected' }
  | { status: 'failed' }
  /** Trybe refused the key: nothing more is sent until the key is fixed (a restart). */
  | { status: 'bad-key' };

/** Give up on a row after this many tries (about two weeks of backing off). */
export const TRYBE_MAX_ATTEMPTS = 25;

/** The wait before try `attempts + 1`: one minute, doubling, at most six hours. */
export function backoffMs(attempts: number): number {
  return Math.min(60_000 * 2 ** Math.max(0, attempts - 1), 6 * 3_600_000);
}

/**
 * What to do after a send. `status` is Trybe's HTTP status, or undefined when there was no answer
 * (network, timeout). `attempts` counts this one. `retryAfterSeconds` from a 429's header.
 */
export function sendOutcome(kind: 'order' | 'refund', status: number | undefined, attempts: number, now: Date, retryAfterSeconds?: number): SendOutcome {
  if (status !== undefined && status >= 200 && status < 300) return { status: 'sent' };
  // An order Trybe already has (a retry after a lost answer) is done.
  if (status === 409 && kind === 'order') return { status: 'sent' };
  if (status === 403) return { status: 'bad-key' };
  // 404 on a refund: Trybe has not processed the order yet. Retried like a 5xx.
  const retry = status === undefined || status === 429 || status >= 500 || (status === 404 && kind === 'refund');
  if (!retry) return { status: 'rejected' };
  if (attempts >= TRYBE_MAX_ATTEMPTS) return { status: 'failed' };
  const wait = status === 429 && retryAfterSeconds && retryAfterSeconds > 0 ? Math.min(retryAfterSeconds * 1000, 6 * 3_600_000) : backoffMs(attempts);
  return { status: 'pending', nextAt: new Date(now.getTime() + wait).toISOString() };
}

// ---- What the providers' webhooks say, as payment facts ------------------------------------

/** A Paddle transaction as its `transaction.*` event carries it (signed by Paddle). */
export interface PaddleTransactionData {
  id?: string;
  status?: string;
  subscription_id?: string | null;
  currency_code?: string;
  custom_data?: Record<string, unknown> | null;
  billed_at?: string | null;
  created_at?: string;
  details?: { totals?: { total?: string; grand_total?: string } | null } | null;
}

/**
 * A paid Paddle transaction as a payment: the transaction id is the order id, the grand total
 * (what the buyer paid, tax included) the value. Undefined for one that is not paid.
 */
export function paddlePayment(data: PaddleTransactionData, sandbox: boolean, now: Date): PaymentFact | undefined {
  if (!data.id || (data.status !== 'paid' && data.status !== 'completed')) return undefined;
  const raw = data.details?.totals?.grand_total ?? data.details?.totals?.total;
  const amountCents = Number(raw);
  if (raw === undefined || !Number.isInteger(amountCents)) return undefined;
  return {
    provider: 'paddle',
    orderId: data.id,
    amountCents,
    currency: (data.currency_code ?? '').toUpperCase(),
    orderTime: new Date(data.billed_at ?? data.created_at ?? now.toISOString()).toISOString(),
    sandbox,
    plus: !!data.subscription_id && data.custom_data?.['kind'] !== 'credits',
  };
}

/** Paddle's `adjustment.*` event: money going back on a transaction. */
export interface PaddleAdjustmentData {
  id?: string;
  action?: string;
  status?: string;
  transaction_id?: string | null;
  currency_code?: string;
  totals?: { total?: string } | null;
}

export interface RefundFact {
  orderId: string;
  refundId: string;
  amountCents: number;
  currency: string;
}

/** An approved refund or a chargeback as a refund for Trybe. Undefined for anything else. */
export function paddleRefund(data: PaddleAdjustmentData): RefundFact | undefined {
  const money = (data.action === 'refund' && data.status === 'approved') || data.action === 'chargeback';
  const amountCents = Number(data.totals?.total);
  if (!money || !data.id || !data.transaction_id || !Number.isInteger(amountCents) || amountCents <= 0) return undefined;
  return { orderId: data.transaction_id, refundId: data.id, amountCents, currency: (data.currency_code ?? '').toUpperCase() };
}

/** The fields of a RevenueCat webhook event that describe a purchase (authenticated by its header). */
export interface RevenueCatPurchaseEvent {
  id?: string;
  type?: string;
  app_user_id?: string;
  transaction_id?: string | null;
  price_in_purchased_currency?: number | null;
  currency?: string | null;
  purchased_at_ms?: number | null;
  event_timestamp_ms?: number | null;
  environment?: string;
  period_type?: string;
  cancel_reason?: string | null;
}

/**
 * A store subscription payment (a first purchase or a renewal) as a payment. A one-off purchase
 * (`NON_RENEWING_PURCHASE`, the coach's credits) is not Plus; a free trial's start pays nothing.
 */
export function revenueCatPayment(event: RevenueCatPurchaseEvent, store: 'apple' | 'google', now: Date): PaymentFact | undefined {
  if (!event.transaction_id) return undefined;
  const plus = event.type === 'INITIAL_PURCHASE' || event.type === 'RENEWAL';
  if (!plus && event.type !== 'NON_RENEWING_PURCHASE') return undefined;
  const currency = (event.currency ?? '').toUpperCase();
  const price = event.price_in_purchased_currency;
  return {
    provider: store,
    orderId: String(event.transaction_id),
    amountCents: typeof price === 'number' && Number.isFinite(price) && price > 0 && currency ? toMinor(price, currency) : 0,
    currency,
    orderTime: new Date(event.purchased_at_ms ?? event.event_timestamp_ms ?? now.getTime()).toISOString(),
    sandbox: event.environment === 'SANDBOX',
    plus,
  };
}

/**
 * A store refund (RevenueCat reports it as a `CANCELLATION` with `cancel_reason`
 * `CUSTOMER_SUPPORT`, the refunded transaction's id and a negative price) as a refund. The event's
 * own id is the refund id. Without a price, the whole order (`fullCents`) is refunded.
 */
export function revenueCatRefund(event: RevenueCatPurchaseEvent, order: { amountCents: number; currency: string } | undefined): RefundFact | undefined {
  if (event.type !== 'CANCELLATION' || event.cancel_reason !== 'CUSTOMER_SUPPORT' || !event.transaction_id || !event.id || !order) return undefined;
  const currency = (event.currency ?? '').toUpperCase() || order.currency;
  const price = event.price_in_purchased_currency;
  const amountCents = typeof price === 'number' && Number.isFinite(price) && price !== 0 && currency === order.currency ? Math.min(toMinor(price, currency), order.amountCents) : order.amountCents;
  return { orderId: String(event.transaction_id), refundId: String(event.id), amountCents, currency: order.currency };
}

// ---- LP-333: later clicks of a signed-in person ---------------------------------------------

/**
 * Clicks on creator links after sign-up, kept as spans: clicks of one code close enough that
 * their 7-day windows touch are one span (`from` the first, `to` the last), so the windows they
 * cover stay exact while the list stays short.
 */
export interface TrybeClickSpan {
  code: string;
  /** ISO 8601. */
  from: string;
  /** ISO 8601. */
  to: string;
}

/** At most this many spans per account, the newest kept. */
export const TRYBE_LATER_CLICKS_MAX = 20;
/** A span is kept this long after its last click: 12 months of payments, plus time to settle. */
export const TRYBE_LATER_CLICK_KEEP_DAYS = 400;

const CREDIT_MS = 7 * 86_400_000;

/**
 * A click a signed-in browser reported, as kept. The time is the browser's (when the page was
 * opened); it is never later than `now` and never more than a day before it. No code, no click.
 */
export function cleanLaterClick(code: unknown, clickedAt: unknown, now: Date): TrybeClick | undefined {
  const click = cleanTrybeClick(code, clickedAt, now);
  if (!click) return undefined;
  const earliest = now.getTime() - 86_400_000;
  return Date.parse(click.clickedAt) < earliest ? { code: click.code, clickedAt: new Date(earliest).toISOString() } : click;
}

/** The spans with one more click: merged into a span of its code it touches, old ones dropped, at most 20. */
export function addLaterClick(spans: TrybeClickSpan[], click: TrybeClick, now: Date): TrybeClickSpan[] {
  const all = [...spans, { code: click.code, from: click.clickedAt, to: click.clickedAt }].sort((a, b) => a.code.localeCompare(b.code) || a.from.localeCompare(b.from));
  const merged: TrybeClickSpan[] = [];
  for (const span of all) {
    const last = merged[merged.length - 1];
    if (last && last.code === span.code && Date.parse(span.from) <= Date.parse(last.to) + CREDIT_MS) {
      if (span.to > last.to) last.to = span.to;
      continue;
    }
    merged.push({ ...span });
  }
  const oldest = now.getTime() - TRYBE_LATER_CLICK_KEEP_DAYS * 86_400_000;
  return merged
    .filter((span) => Date.parse(span.to) >= oldest)
    .sort((a, b) => b.to.localeCompare(a.to))
    .slice(0, TRYBE_LATER_CLICKS_MAX);
}

/** Whether a payment at `paidAt` falls within 7 × 24 h after any click of the span. */
export function spanCovers(span: { from: string; to: string }, paidAt: string): boolean {
  const at = Date.parse(paidAt);
  return at >= Date.parse(span.from) && at <= Date.parse(span.to) + CREDIT_MS;
}
