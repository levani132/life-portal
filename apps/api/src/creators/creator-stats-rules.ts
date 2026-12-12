import { CREATOR_BIO_BASE, creatorShareUrl, type CreatorFunnel, type CreatorMoney, type CreatorStatsDetail, type MyCreatorCounts, type MyCreatorStats, type TrybeUnavailable } from '@life-portal/shared-types';

/**
 * LP-332: how a creator's videos perform, from link visit to money. Pure: every input is plain
 * data and "now" is an argument. Counts and totals only: an account goes in, a number comes out.
 *
 * - A **sign-up** is an account made through the link (its `attribution.trybeCode`).
 * - A **trial** is one of those that started the free week.
 * - **Paying** is one with at least one reported Plus payment not refunded in full.
 * - **Revenue** is their reported payments less refunds, per currency, never converted.
 * - **Retention at month N** (2 or 3): of the paying accounts whose month-N payment was due at
 *   least `RENEWAL_GRACE_DAYS` ago (first payment + N − 1 months), the ones that paid it: a payment,
 *   not refunded in full, at or after first + N − 1 months − `RENEWAL_GRACE_DAYS`. A yearly plan
 *   paid for the year, so a yearly payer counts as retained.
 */

/** A renewal may come a few days early (billing date drift) or late (card retries). */
export const RENEWAL_GRACE_DAYS = 3;

export interface FunnelPayment {
  paidAt: string;
  amountCents: number;
  refundedCents: number;
  currency: string;
}

export interface FunnelAccount {
  code: string;
  trial: boolean;
  yearly: boolean;
  payments: FunnelPayment[];
}

const DAY_MS = 86_400_000;

function addMonths(iso: string, months: number): number {
  const date = new Date(iso);
  date.setUTCMonth(date.getUTCMonth() + months);
  return date.getTime();
}

export function emptyFunnel(): CreatorFunnel {
  return { visits: 0, signups: 0, trials: 0, paying: 0, revenue: [], month2: { eligible: 0, retained: 0 }, month3: { eligible: 0, retained: 0 } };
}

/** Whether a paying account reached month `n`: undefined when that month is not due yet. */
export function retainedAt(account: FunnelAccount, n: 2 | 3, now: Date): boolean | undefined {
  const kept = account.payments.filter((payment) => payment.amountCents - payment.refundedCents > 0).sort((a, b) => a.paidAt.localeCompare(b.paidAt));
  if (!kept.length) return undefined;
  const due = addMonths(kept[0].paidAt, n - 1);
  if (now.getTime() < due + RENEWAL_GRACE_DAYS * DAY_MS) return undefined;
  if (account.yearly) return true;
  return kept.some((payment) => Date.parse(payment.paidAt) >= due - RENEWAL_GRACE_DAYS * DAY_MS);
}

function addMoney(into: Map<string, number>, currency: string, cents: number): void {
  into.set(currency, (into.get(currency) ?? 0) + cents);
}

function moneyList(map: Map<string, number>): CreatorMoney[] {
  return [...map.entries()].map(([currency, cents]) => ({ currency, cents })).sort((a, b) => a.currency.localeCompare(b.currency));
}

/** The funnel of each code: its visits and the accounts that came through it. */
export function funnelsByCode(accounts: FunnelAccount[], visits: Record<string, number>, now: Date): Record<string, CreatorFunnel> {
  const out: Record<string, CreatorFunnel> = {};
  const revenue = new Map<string, Map<string, number>>();
  const of = (code: string) => (out[code] ??= emptyFunnel());
  for (const [code, count] of Object.entries(visits)) of(code).visits += count;
  for (const account of accounts) {
    const funnel = of(account.code);
    funnel.signups += 1;
    if (account.trial) funnel.trials += 1;
    const money = revenue.get(account.code) ?? new Map<string, number>();
    revenue.set(account.code, money);
    let paid = false;
    for (const payment of account.payments) {
      const kept = Math.max(0, payment.amountCents - payment.refundedCents);
      if (kept > 0) paid = true;
      addMoney(money, payment.currency, kept);
    }
    if (!paid) continue;
    funnel.paying += 1;
    for (const n of [2, 3] as const) {
      const reached = retainedAt(account, n, now);
      if (reached === undefined) continue;
      const bucket = n === 2 ? funnel.month2 : funnel.month3;
      bucket.eligible += 1;
      if (reached) bucket.retained += 1;
    }
  }
  for (const [code, money] of revenue) out[code].revenue = moneyList(new Map([...money].filter(([, cents]) => cents > 0)));
  return out;
}

/** Several funnels summed (a creator's codes). */
export function sumFunnels(funnels: CreatorFunnel[]): CreatorFunnel {
  const total = emptyFunnel();
  const money = new Map<string, number>();
  for (const funnel of funnels) {
    total.visits += funnel.visits;
    total.signups += funnel.signups;
    total.trials += funnel.trials;
    total.paying += funnel.paying;
    for (const item of funnel.revenue) addMoney(money, item.currency, item.cents);
    total.month2.eligible += funnel.month2.eligible;
    total.month2.retained += funnel.month2.retained;
    total.month3.eligible += funnel.month3.eligible;
    total.month3.retained += funnel.month3.retained;
  }
  total.revenue = moneyList(money);
  return total;
}

/** Money lists summed per currency. */
export function sumMoney(lists: CreatorMoney[][]): CreatorMoney[] {
  const money = new Map<string, number>();
  for (const list of lists) for (const item of list) addMoney(money, item.currency, item.cents);
  return moneyList(new Map([...money].filter(([, cents]) => cents !== 0)));
}

/**
 * LP-343: one creator's submissions, the first per code, from Trybe's list of every creator's.
 * The only way a creator's own page picks its videos: another creator's code never passes.
 */
export function ownSubmissions<T extends { code: string; creator: { id: string } }>(items: T[], creatorId: string): Map<string, T> {
  const mine = new Map<string, T>();
  for (const item of items) if (item.creator.id === creatorId && !mine.has(item.code)) mine.set(item.code, item);
  return mine;
}

const counts = (funnel: CreatorFunnel): MyCreatorCounts => ({ visits: funnel.visits, signups: funnel.signups, trials: funnel.trials, paying: funnel.paying });

/**
 * LP-343: what the creator sees of the developer's view of them (`CreatorStatsService.detail`):
 * the same numbers, narrowed to counts per video, their bonuses and Trybe's own credit. Revenue,
 * retention, views, held reasons and payment counts stay the developer's.
 */
export function myCreatorStats(detail: CreatorStatsDetail, rateBp: number, unavailable?: TrybeUnavailable, bio?: { canChange: boolean }): MyCreatorStats {
  const { trybe } = detail;
  return {
    linked: true,
    // LP-355: their bio link, with what came through it (counts only).
    ...(detail.bioName
      ? { bioLink: { name: detail.bioName, url: `${CREATOR_BIO_BASE}${detail.bioName}`, canChange: bio?.canChange ?? false, counts: counts(detail.bio ?? emptyFunnel()) } }
      : {}),
    totals: counts(detail.funnel),
    // LP-345: each own video's link to share; one with no code yet is listed without counts.
    videos: [
      ...detail.submissions.map((item) => ({
      code: item.code,
      shareUrl: creatorShareUrl(item.code),
      ...(item.videoUrl ? { videoUrl: item.videoUrl } : {}),
      ...(item.title ? { title: item.title } : {}),
      ...(item.platform ? { platform: item.platform } : {}),
      ...(item.submittedAt ? { submittedAt: item.submittedAt } : {}),
      ...(item.thumbnailUrl ? { thumbnailUrl: item.thumbnailUrl } : {}),
      ...(item.firstLine ? { firstLine: item.firstLine } : {}),
      counts: counts(item.funnel),
      })),
      ...(detail.uncoded ?? []).map((item) => ({
        ...(item.videoUrl ? { videoUrl: item.videoUrl } : {}),
        ...(item.title ? { title: item.title } : {}),
        ...(item.platform ? { platform: item.platform } : {}),
        ...(item.submittedAt ? { submittedAt: item.submittedAt } : {}),
        ...(item.thumbnailUrl ? { thumbnailUrl: item.thumbnailUrl } : {}),
        counts: { visits: 0, signups: 0, trials: 0, paying: 0 },
      })),
    ],
    bonuses: {
      sent: detail.history.map((item) => ({ date: item.sentAt.slice(0, 10), currency: item.currency, amountCents: item.amountCents })),
      owed: detail.bonus.owed,
      waiting: detail.bonus.waiting,
    },
    trybe: {
      ...(trybe.start ? { start: trybe.start } : {}),
      ...(trybe.end ? { end: trybe.end } : {}),
      ...(trybe.unavailable ? { unavailable: trybe.unavailable } : { earningsCents: trybe.earningsCents ?? 0, conversions: trybe.trybeConversions ?? 0 }),
    },
    rateBp,
    ...(detail.codesPartial ? { partial: true } : {}),
    ...(unavailable ? { unavailable } : {}),
  };
}
