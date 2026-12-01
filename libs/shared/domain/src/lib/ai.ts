import type { AiTier, EntitlementSource } from '@life-portal/shared-types';

/** A person's stored entitlement, as the rules need it. Days are YYYY-MM-DD. */
export interface EntitlementFacts {
  /** Plus from a payment or the developer; absent `until` means until cancelled. */
  plus?: { source: EntitlementSource; until?: string; active: boolean };
  trialStartedOn?: string;
  trialUntil?: string;
  trialOffers?: number;
  lastTrialOfferOn?: string;
}

/** Spec 053: the tier on `today`. Plus wins over a trial; nothing current means Free. */
export function effectiveTier(facts: EntitlementFacts | undefined, today: string): AiTier {
  if (facts?.plus?.active && (!facts.plus.until || today <= facts.plus.until)) return 'plus';
  if (facts?.trialUntil && today <= facts.trialUntil) return 'trial';
  return 'free';
}

/** The last day of a trial started on `today` that lasts `days` days (today counts as day 1). */
export function trialEnd(today: string, days: number): string {
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + Math.max(1, days) - 1);
  return date.toISOString().slice(0, 10);
}

/** At most this many gentle reminders that a free week is waiting, this far apart. */
export const TRIAL_REMINDERS = 3;
export const TRIAL_REMINDER_GAP_DAYS = 21;

/**
 * Whether to show the "a free week is waiting" card now: the trial was never used, the person
 * is not on Plus, fewer than three reminders so far, and at least three weeks since the last.
 */
export function offerTrialNow(facts: EntitlementFacts | undefined, today: string): boolean {
  if (facts?.trialStartedOn) return false;
  if (effectiveTier(facts, today) !== 'free') return false;
  if ((facts?.trialOffers ?? 0) >= TRIAL_REMINDERS) return false;
  if (!facts?.lastTrialOfferOn) return true;
  return daysBetween(facts.lastTrialOfferOn, today) >= TRIAL_REMINDER_GAP_DAYS;
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** How far through its month `today` is, 0 to 1 (the 15th of a 30-day month is 0.5). */
export function monthShare(today: string): number {
  const [year, month, day] = today.split('-').map(Number);
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return Math.min(1, Math.max(0, day / days));
}

/** The first day of the month after `today`'s. */
export function nextMonthStart(today: string): string {
  const [year, month] = today.split('-').map(Number);
  return new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
}

export type UsageWarning = 'pace' | 'p90' | 'p100';

/**
 * Spec 053 (LP-64): which warning to send after some use, if any, and at most one of each a month.
 * The pace warning compares use with time: projected = used ÷ share of the month passed. It warns
 * when the projection runs out before the month ends and at least half is used, so 70% by the 15th
 * warns and 70% by the 22nd does not. 90% and 100% always warn, once each.
 */
export function usageWarning(usedShare: number, today: string, warned: Partial<Record<UsageWarning, boolean>>): UsageWarning | null {
  if (usedShare >= 1) return warned.p100 ? null : 'p100';
  if (usedShare >= 0.9) return warned.p90 ? null : 'p90';
  if (warned.pace || usedShare < 0.5) return null;
  const projected = usedShare / Math.max(monthShare(today), 1 / 31);
  return projected > 1.05 ? 'pace' : null;
}

/** Estimated revenue in cents from paying people, less fees: web card about 2.9% + 30¢, stores 15%. */
export function netRevenueCents(priceCents: number, source: EntitlementSource): number {
  if (source === 'stripe') return Math.max(0, Math.round(priceCents * 0.971 - 30));
  // Paddle (merchant of record): 5% + 50¢, taxes already taken out of the price by Paddle.
  if (source === 'paddle') return Math.max(0, Math.round(priceCents * 0.95 - 50));
  if (source === 'apple' || source === 'google') return Math.round(priceCents * 0.85);
  return 0;
}
