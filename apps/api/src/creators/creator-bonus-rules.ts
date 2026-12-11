import {
  CREATOR_BONUS_SETTLE_DAYS,
  TRYBE_CREDIT_DAYS,
  type CreatorBonusDeduction,
  type CreatorBonusHold,
  type CreatorBonusLine,
  type CreatorBonusPayment,
} from '@life-portal/shared-types';
import { spanCovers, windowEnd, type TrybeClick, type TrybeClickSpan } from '../billing/trybe-rules';

/**
 * LP-331: what each creator is owed as a Manual Bonus, sent by hand in Trybe for the payments
 * Trybe does not credit itself. Pure: every input is plain data and "now" is an argument.
 *
 * - Trybe credits a payment made within 7 days (7 × 24 h) of the customer's last click on the
 *   creator's link; those are Trybe's and never a bonus.
 * - Every other reported Plus payment of an account that came through a link is owed at the
 *   commission rate, inside the same 12 months from the account's first payment as reporting.
 * - A payment joins a list once it is 14 days old, so a quick refund never needs taking back.
 * - A payment refunded before its bonus is sent is owed on what was kept. A refund of a payment
 *   a sent bonus covered is taken off that creator's next list in the same currency, never below
 *   zero; what does not fit waits for the list after.
 * - Payments and refunds a sent bonus covered are never listed again.
 * - Money stays in the payment's currency: one line per creator and currency, never converted.
 * - LP-333: a payment within 7 × 24 h after a later click (one the person made signed in) of a
 *   code of the same creator is Trybe's too, and never a bonus. Trybe cannot tell us which orders
 *   it credited, so `expectedCredits()` and `crossCheckHold()` compare what we expect it credited
 *   with its own creator performance, and hold the creator's bonus when Trybe shows more.
 * - LP-341: a payment of an account with a link code but no visitor ID (`notReported`, from
 *   `code_payments`) was never reported to Trybe, so Trybe credits none of them: every one is owed,
 *   the first week's too, inside the same 12 months, and the cross-check expects no credit for it.
 */

/** A `trybe_orders` (or, LP-341, `code_payments`) row as the rules read it. */
export interface BonusPaymentRow {
  id: string;
  userId: string;
  kind: 'order' | 'refund';
  orderId: string;
  amountCents: number;
  currency: string;
  /** When it was paid or refunded (ISO 8601). */
  orderTime: string;
  /** LP-341: never reported to Trybe (the account has no visitor ID), so Trybe credits none of it. */
  notReported?: true;
}

/** A bonus already marked as sent. */
export interface SentBonusFacts {
  creatorId: string;
  currency: string;
  rateBp: number;
  /** Payments (and refunds taken off them before sending) it covered. */
  paymentIds: string[];
  /** Later refunds it took off, and how much of each. */
  deductions: { id: string; cents: number }[];
}

export interface BonusInput {
  payments: BonusPaymentRow[];
  /** The click each account came with, by account. */
  clicks: Record<string, TrybeClick>;
  /** LP-333: later clicks, as spans, by account. */
  later?: Record<string, TrybeClickSpan[]>;
  /** The creator behind each link code. */
  creators: Record<string, { id: string; name: string }>;
  sent: SentBonusFacts[];
  rateBp: number;
  now: Date;
}

/** A line as computed, with the refunds folded into its payments (recorded when it is sent). */
export interface BonusLineFacts extends CreatorBonusLine {
  foldedRefundIds: string[];
}

export interface BonusCreatorFacts {
  creatorId: string;
  name: string;
  lines: BonusLineFacts[];
}

export interface BonusResult {
  creators: BonusCreatorFacts[];
  unknownCodes: { code: string; payments: number }[];
  credited: number;
}

const DAY_MS = 86_400_000;
const TRYBE_CREDIT_MS = TRYBE_CREDIT_DAYS * DAY_MS;

/** The commission on an amount, in whole minor units (rounded half up). */
export function commissionCents(amountCents: number, rateBp: number): number {
  return Math.round((Math.max(0, amountCents) * rateBp) / 10_000);
}

/** Whether Trybe credits this payment itself: paid within 7 × 24 h after the last click. */
export function trybeCredits(clickedAt: string, paidAt: string): boolean {
  const gap = Date.parse(paidAt) - Date.parse(clickedAt);
  return gap >= 0 && gap <= TRYBE_CREDIT_MS;
}

/** Whether a payment is old enough to list: 14 days since it was paid. */
export function settled(paidAt: string, now: Date): boolean {
  return now.getTime() - Date.parse(paidAt) >= CREATOR_BONUS_SETTLE_DAYS * DAY_MS;
}

/** The day (UTC) a payment becomes old enough to list. */
export function settlesOn(paidAt: string): string {
  return new Date(Date.parse(paidAt) + CREATOR_BONUS_SETTLE_DAYS * DAY_MS).toISOString().slice(0, 10);
}

type Bucket = {
  creatorId: string;
  name: string;
  currency: string;
  payments: CreatorBonusPayment[];
  foldedRefundIds: string[];
  pending: CreatorBonusDeduction[];
  waiting: { count: number; commissionCents: number; settlesOn?: string };
};

/** Who a code pays: its creator's id, or the code itself when Trybe's map does not know it. */
function creatorKey(code: string, creators: Record<string, { id: string }>): string {
  return creators[code]?.id ?? `code:${code}`;
}

/**
 * LP-333: whether Trybe credits this payment to the creator `key`: within 7 × 24 h after the
 * sign-up click, or after any later click, of a code of that creator.
 */
export function creditedTo(
  key: string,
  userId: string,
  paidAt: string,
  facts: { clicks: Record<string, TrybeClick>; later?: Record<string, TrybeClickSpan[]>; creators: Record<string, { id: string }> },
): boolean {
  const click = facts.clicks[userId];
  if (click && creatorKey(click.code, facts.creators) === key && trybeCredits(click.clickedAt, paidAt)) return true;
  return (facts.later?.[userId] ?? []).some((span) => creatorKey(span.code, facts.creators) === key && spanCovers(span, paidAt));
}

const byTime = <T extends { orderTime: string }>(a: T, b: T) => a.orderTime.localeCompare(b.orderTime);

export function bonusLines(input: BonusInput): BonusResult {
  const orders = input.payments.filter((row) => row.kind === 'order').sort(byTime);
  const refunds = input.payments.filter((row) => row.kind === 'refund').sort(byTime);
  const refundsOf = new Map<string, BonusPaymentRow[]>();
  for (const refund of refunds) refundsOf.set(refund.orderId, [...(refundsOf.get(refund.orderId) ?? []), refund]);

  const firstPaid = new Map<string, string>();
  for (const order of orders) if (!firstPaid.has(order.userId)) firstPaid.set(order.userId, order.orderTime);

  const coveredBy = new Map<string, SentBonusFacts>();
  const taken = new Map<string, number>();
  for (const bonus of input.sent) {
    for (const id of bonus.paymentIds) coveredBy.set(id, bonus);
    for (const deduction of bonus.deductions) taken.set(deduction.id, (taken.get(deduction.id) ?? 0) + deduction.cents);
  }

  const buckets = new Map<string, Bucket>();
  const bucket = (creatorId: string, name: string, currency: string): Bucket => {
    const key = `${creatorId}\u0000${currency}`;
    let found = buckets.get(key);
    if (!found) {
      found = { creatorId, name, currency, payments: [], foldedRefundIds: [], pending: [], waiting: { count: 0, commissionCents: 0 } };
      buckets.set(key, found);
    }
    return found;
  };
  const unknown = new Map<string, number>();
  let credited = 0;

  for (const order of orders) {
    const click = input.clicks[order.userId];
    if (!click) continue;
    const first = firstPaid.get(order.userId) ?? order.orderTime;
    if (order.orderTime >= windowEnd(first)) continue;
    if (!order.notReported && creditedTo(creatorKey(click.code, input.creators), order.userId, order.orderTime, input)) {
      credited += 1;
      continue;
    }
    const sent = coveredBy.get(order.id);
    if (sent) {
      // Paid already: a refund since is taken off the creator's next list, up to what was paid.
      const before = (refundsOf.get(order.orderId) ?? []).filter((refund) => sent.paymentIds.includes(refund.id));
      let cap = commissionCents(order.amountCents - before.reduce((sum, refund) => sum + refund.amountCents, 0), sent.rateBp);
      for (const refund of refundsOf.get(order.orderId) ?? []) {
        if (sent.paymentIds.includes(refund.id)) continue;
        const due = Math.min(commissionCents(refund.amountCents, sent.rateBp), cap);
        cap -= due;
        const left = due - (taken.get(refund.id) ?? 0);
        if (left > 0) bucket(sent.creatorId, input.creators[click.code]?.name ?? sent.creatorId, sent.currency).pending.push({ id: refund.id, refundedAt: refund.orderTime, cents: left });
      }
      continue;
    }
    const creator = input.creators[click.code];
    if (!creator) {
      unknown.set(click.code, (unknown.get(click.code) ?? 0) + 1);
      continue;
    }
    const folded = refundsOf.get(order.orderId) ?? [];
    const refundedCents = Math.min(order.amountCents, folded.reduce((sum, refund) => sum + refund.amountCents, 0));
    const commission = commissionCents(order.amountCents - refundedCents, input.rateBp);
    if (commission <= 0) continue;
    const line = bucket(creator.id, creator.name, order.currency);
    if (!settled(order.orderTime, input.now)) {
      line.waiting.count += 1;
      line.waiting.commissionCents += commission;
      const on = settlesOn(order.orderTime);
      if (!line.waiting.settlesOn || on < line.waiting.settlesOn) line.waiting.settlesOn = on;
      continue;
    }
    line.payments.push({ id: order.id, paidAt: order.orderTime, amountCents: order.amountCents, refundedCents, commissionCents: commission });
    line.foldedRefundIds.push(...folded.map((refund) => refund.id));
  }

  const creators = new Map<string, BonusCreatorFacts>();
  for (const found of buckets.values()) {
    const grossCents = found.payments.reduce((sum, payment) => sum + payment.commissionCents, 0);
    const deductions: CreatorBonusDeduction[] = [];
    let room = grossCents;
    let owing = 0;
    for (const deduction of found.pending.sort((a, b) => a.refundedAt.localeCompare(b.refundedAt))) {
      const cents = Math.min(deduction.cents, room);
      room -= cents;
      owing += deduction.cents - cents;
      if (cents > 0) deductions.push({ ...deduction, cents });
    }
    const deductedCents = grossCents - room;
    const line: BonusLineFacts = {
      currency: found.currency,
      payments: found.payments,
      grossCents,
      deductions,
      deductedCents,
      amountCents: grossCents - deductedCents,
      carryCents: owing,
      waiting: found.waiting,
      foldedRefundIds: found.foldedRefundIds,
    };
    const creator = creators.get(found.creatorId) ?? { creatorId: found.creatorId, name: found.name, lines: [] };
    creator.lines.push(line);
    creators.set(found.creatorId, creator);
  }
  for (const creator of creators.values()) creator.lines.sort((a, b) => a.currency.localeCompare(b.currency));

  return {
    creators: [...creators.values()].sort((a, b) => a.name.localeCompare(b.name) || a.creatorId.localeCompare(b.creatorId)),
    unknownCodes: [...unknown.entries()].map(([code, payments]) => ({ code, payments })).sort((a, b) => a.code.localeCompare(b.code)),
    credited,
  };
}

/**
 * The days to ask Trybe's creator performance about, to compare with a line: from the earliest
 * payment listed to yesterday (Trybe rejects a future end), at most 365 days. None when there is
 * nothing to compare.
 */
export function crossCheckRange(today: string, paidAts: string[]): { start: string; end: string } | undefined {
  if (!paidAts.length) return undefined;
  const end = new Date(Date.parse(`${today}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10);
  const earliest = new Date(Date.parse(`${end}T00:00:00Z`) - 364 * DAY_MS).toISOString().slice(0, 10);
  const first = [...paidAts].sort()[0].slice(0, 10);
  const start = first > earliest ? first : earliest;
  return start > end ? undefined : { start, end };
}

/** Whether a list line is still exactly what the developer saw (same payments, same amount). */
export function sameLine(line: BonusLineFacts | undefined, paymentIds: string[], amountCents: number): boolean {
  if (!line || !line.payments.length) return false;
  const shown = [...paymentIds].sort();
  const now = line.payments.map((payment) => payment.id).sort();
  return line.amountCents === amountCents && shown.length === now.length && shown.every((id, index) => id === now[index]);
}

/** What we expect Trybe credited a creator over some days: payments within 7 days of a known click. */
export interface ExpectedCredits {
  conversions: number;
  /** Gross, per currency, never converted. */
  gmv: { currency: string; cents: number }[];
}

/**
 * LP-333: the payments (orders, any account we know a click of) paid on `start`..`end` (UTC days,
 * inclusive) within 7 × 24 h after a click of one of the creator's codes, counted as Trybe would.
 */
export function expectedCredits(
  facts: { payments: BonusPaymentRow[]; clicks: Record<string, TrybeClick>; later?: Record<string, TrybeClickSpan[]>; creators: Record<string, { id: string }> },
  creatorId: string,
  start: string,
  end: string,
): ExpectedCredits {
  let conversions = 0;
  const gmv = new Map<string, number>();
  for (const row of facts.payments) {
    // LP-341: Trybe never heard of a payment it was not sent.
    if (row.kind !== 'order' || row.notReported) continue;
    const day = row.orderTime.slice(0, 10);
    if (day < start || day > end) continue;
    if (!creditedTo(creatorId, row.userId, row.orderTime, facts)) continue;
    conversions += 1;
    gmv.set(row.currency, (gmv.get(row.currency) ?? 0) + row.amountCents);
  }
  return { conversions, gmv: [...gmv.entries()].map(([currency, cents]) => ({ currency, cents })).sort((a, b) => a.currency.localeCompare(b.currency)) };
}

/** Trybe's GMV may differ from ours by rounding; more than this (USD cents) is a mismatch. */
export const GMV_TOLERANCE_CENTS = 100;

/**
 * LP-333: whether a creator's bonus is held for the developer to check before sending: Trybe's
 * figures could not be read, Trybe counts more conversions than we expect, or (when every expected
 * payment is in USD, Trybe's currency) more GMV. Undefined when they agree.
 */
export function crossCheckHold(
  expected: ExpectedCredits,
  trybe: { unavailable?: string; trybeConversions?: number; trybeGmvCents?: number },
): CreatorBonusHold | undefined {
  if (trybe.unavailable || trybe.trybeConversions === undefined) return { why: 'unavailable' };
  if (trybe.trybeConversions > expected.conversions) return { why: 'conversions', extraConversions: trybe.trybeConversions - expected.conversions };
  const onlyUsd = expected.gmv.every((item) => item.currency === 'USD');
  const usd = expected.gmv.find((item) => item.currency === 'USD')?.cents ?? 0;
  if (onlyUsd && trybe.trybeGmvCents !== undefined && trybe.trybeGmvCents > usd + GMV_TOLERANCE_CENTS) return { why: 'gmv', extraGmvCents: trybe.trybeGmvCents - usd };
  return undefined;
}
