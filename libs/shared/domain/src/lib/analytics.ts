import { VISIT_SOURCES, type Arrival, type SiteCount, type SubscriptionEventKind, type UsageKind } from '@life-portal/shared-types';
import { addDays } from './dates';
import { campaignKey } from './usage';

/**
 * Spec 059: the analytics in Menu → Numbers, computed from counts and day-level facts. Pure, with
 * "today" and the window explicit; nothing it returns names a person.
 */

export interface AnalyticsAccount {
  userId: string;
  /** The day the account was made. */
  day: string;
  arrival?: Arrival;
}
export interface AnalyticsActivity {
  userId: string;
  day: string;
  kind: UsageKind;
}
export interface AnalyticsEvent {
  day: string;
  kind: SubscriptionEventKind;
  provider: string;
  interval?: string;
  currency?: string;
  amountCents?: number;
  group?: string;
  campaign?: string;
}
export interface PaidNow {
  provider: string;
  interval?: string;
  currency?: string;
  trial: boolean;
  /** The plan's list price for its interval, in `currency`. */
  priceCents?: number;
}
export interface AnalyticsInput {
  from: string;
  to: string;
  today: string;
  /** Accounts made from 37 days before `from` (for retention) to `to`. */
  accounts: AnalyticsAccount[];
  /** Activity from 37 days before `from` to `to`. */
  activity: AnalyticsActivity[];
  counts: SiteCount[];
  events: AnalyticsEvent[];
  paidNow: PaidNow[];
  /** Rows written per day and kind (meals, workouts, …), for feature use. */
  rows: { day: string; kind: UsageKind; count: number }[];
}

export interface FunnelCounts {
  visits: number;
  signupViews: number;
  codesSent: number;
  accounts: number;
  activated: number;
  trials: number;
  paid: number;
}
export interface AttributionRow {
  key: string;
  visits: number;
  accounts: number;
  activated: number;
  trials: number;
  paid: number;
  /** Estimated gross from first payments and renewals, per currency. */
  revenueCents: Record<string, number>;
}
export interface RetentionRow {
  /** The Monday of the sign-up week. */
  week: string;
  size: number;
  /** Shares 0–1 active on day 1, and within the weeks starting on days 7, 14 and 30; null when too young. */
  d1: number | null;
  d7: number | null;
  d14: number | null;
  d30: number | null;
}
export type EventCounts = Record<SubscriptionEventKind, number>;
export interface AnalyticsReport {
  from: string;
  to: string;
  funnel: FunnelCounts;
  channels: AttributionRow[];
  campaigns: AttributionRow[];
  retention: RetentionRow[];
  subscriptions: {
    days: ({ day: string } & EventCounts)[];
    totals: EventCounts;
    byProvider: Record<string, number>;
    byInterval: Record<string, number>;
  };
  revenue: {
    days: { day: string; cents: Record<string, number> }[];
    totalCents: Record<string, number>;
    /** Monthly recurring revenue now, per currency: monthly plans in full, yearly ones as a twelfth. */
    mrrCents: Record<string, number>;
    payingNow: number;
    trialsNow: number;
  };
  features: {
    days: ({ day: string } & Record<UsageKind, number>)[];
    totals: Record<UsageKind, number>;
    activePeople: number;
  };
}

const KINDS: UsageKind[] = ['food', 'training', 'weight', 'post', 'social'];
const EVENT_KINDS: SubscriptionEventKind[] = ['trial', 'paid', 'renewal', 'cancelled', 'ended', 'refund'];
/** Days an activation is counted within, and the days logged to be activated. */
export const ACTIVATION_WINDOW_DAYS = 7;
export const ACTIVATION_DAYS = 3;
/** The key for accounts and events with no arrival (app sign-ups, accounts made before arrivals). */
export const NO_ARRIVAL = 'unknown';

const daysBetween = (from: string, to: string): string[] => {
  const out: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) out.push(day);
  return out;
};
const zeroEvents = (): EventCounts => Object.fromEntries(EVENT_KINDS.map((kind) => [kind, 0])) as EventCounts;
const zeroKinds = (): Record<UsageKind, number> => Object.fromEntries(KINDS.map((kind) => [kind, 0])) as Record<UsageKind, number>;
const addCents = (into: Record<string, number>, currency: string | undefined, cents: number | undefined) => {
  if (!cents) return;
  const key = currency ?? 'usd';
  into[key] = (into[key] ?? 0) + cents;
};
/** The Monday of a day's week. */
export function mondayOf(day: string): string {
  const weekday = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
  return addDays(day, -weekday);
}

/** Accounts that logged food or a workout on `ACTIVATION_DAYS` days within their first week. */
export function activatedAccounts(accounts: AnalyticsAccount[], activity: AnalyticsActivity[]): Set<string> {
  const made = new Map(accounts.map((account) => [account.userId, account.day]));
  const days = new Map<string, Set<string>>();
  for (const row of activity) {
    if (row.kind !== 'food' && row.kind !== 'training') continue;
    const start = made.get(row.userId);
    if (!start || row.day < start || row.day > addDays(start, ACTIVATION_WINDOW_DAYS - 1)) continue;
    const set = days.get(row.userId) ?? new Set<string>();
    set.add(row.day);
    days.set(row.userId, set);
  }
  return new Set([...days].filter(([, set]) => set.size >= ACTIVATION_DAYS).map(([userId]) => userId));
}

export function analyticsReport(input: AnalyticsInput): AnalyticsReport {
  const { from, to, today } = input;
  const inRange = (day: string) => day >= from && day <= to;
  const accounts = input.accounts.filter((account) => inRange(account.day));
  const activated = activatedAccounts(input.accounts, input.activity);
  const events = input.events.filter((event) => inRange(event.day));
  const counts = input.counts.filter((count) => inRange(count.day));
  const sum = (metric: string, key?: string) => counts.filter((c) => c.metric === metric && (key === undefined || c.key === key)).reduce((n, c) => n + c.count, 0);

  const funnel: FunnelCounts = {
    visits: sum('visit'),
    signupViews: sum('visit', 'register'),
    codesSent: sum('codeSent'),
    accounts: accounts.length,
    activated: accounts.filter((account) => activated.has(account.userId)).length,
    trials: events.filter((event) => event.kind === 'trial').length,
    paid: events.filter((event) => event.kind === 'paid').length,
  };

  // Per channel and per campaign: visits from the counters, accounts by their arrival, payments
  // by the arrival copied onto each event.
  const attribution = (keyOfAccount: (a: AnalyticsAccount) => string | undefined, keyOfEvent: (e: AnalyticsEvent) => string | undefined, visits: Map<string, number>, keys: string[]): AttributionRow[] => {
    const rows = new Map<string, AttributionRow>();
    const row = (key: string) => {
      let found = rows.get(key);
      if (!found) {
        found = { key, visits: 0, accounts: 0, activated: 0, trials: 0, paid: 0, revenueCents: {} };
        rows.set(key, found);
      }
      return found;
    };
    for (const key of keys) row(key);
    for (const [key, count] of visits) row(key).visits += count;
    for (const account of accounts) {
      const key = keyOfAccount(account);
      if (!key) continue;
      row(key).accounts++;
      if (activated.has(account.userId)) row(key).activated++;
    }
    for (const event of events) {
      const key = keyOfEvent(event);
      if (!key) continue;
      if (event.kind === 'trial') row(key).trials++;
      if (event.kind === 'paid') row(key).paid++;
      if (event.kind === 'paid' || event.kind === 'renewal') addCents(row(key).revenueCents, event.currency, event.amountCents);
    }
    return [...rows.values()].filter((each) => each.visits || each.accounts || each.trials || each.paid).sort((a, b) => b.paid - a.paid || b.accounts - a.accounts || b.visits - a.visits || a.key.localeCompare(b.key));
  };
  const sourceVisits = new Map<string, number>();
  for (const count of counts.filter((c) => c.metric === 'source')) sourceVisits.set(count.key, (sourceVisits.get(count.key) ?? 0) + count.count);
  const campaignVisits = new Map<string, number>();
  for (const count of counts.filter((c) => c.metric === 'campaign')) campaignVisits.set(count.key, (campaignVisits.get(count.key) ?? 0) + count.count);
  const channels = attribution(
    (account) => account.arrival?.group ?? NO_ARRIVAL,
    (event) => event.group ?? NO_ARRIVAL,
    sourceVisits,
    [...VISIT_SOURCES],
  );
  const campaigns = attribution(
    (account) => (account.arrival && (account.arrival.source || account.arrival.campaign) ? campaignKey(account.arrival) : undefined),
    (event) => event.campaign,
    campaignVisits,
    [],
  );

  // Retention by sign-up week, for the weeks that start in the window.
  const activeDays = new Map<string, Set<string>>();
  for (const row of input.activity) {
    const set = activeDays.get(row.userId) ?? new Set<string>();
    set.add(row.day);
    activeDays.set(row.userId, set);
  }
  const cohorts = new Map<string, AnalyticsAccount[]>();
  for (const account of input.accounts) {
    const week = mondayOf(account.day);
    if (week < mondayOf(from) || week > to) continue;
    cohorts.set(week, [...(cohorts.get(week) ?? []), account]);
  }
  const share = (members: AnalyticsAccount[], offset: number, span: number): number | null => {
    // The whole cohort must have reached the end of the window.
    const youngest = members.reduce((max, m) => (m.day > max ? m.day : max), members[0].day);
    if (addDays(youngest, offset + span - 1) > today) return null;
    const back = members.filter((m) => {
      const days = activeDays.get(m.userId);
      if (!days) return false;
      for (let i = 0; i < span; i++) if (days.has(addDays(m.day, offset + i))) return true;
      return false;
    }).length;
    return members.length ? back / members.length : null;
  };
  const retention: RetentionRow[] = [...cohorts]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([week, members]) => ({ week, size: members.length, d1: share(members, 1, 1), d7: share(members, 7, 7), d14: share(members, 14, 7), d30: share(members, 30, 7) }));

  // Subscriptions and revenue.
  const days = daysBetween(from, to);
  const byDay = new Map(days.map((day) => [day, zeroEvents()]));
  const revenueByDay = new Map<string, Record<string, number>>(days.map((day) => [day, {}]));
  const totals = zeroEvents();
  const byProvider: Record<string, number> = {};
  const byInterval: Record<string, number> = {};
  const totalCents: Record<string, number> = {};
  for (const event of events) {
    byDay.get(event.day)![event.kind]++;
    totals[event.kind]++;
    if (event.kind === 'paid' || event.kind === 'renewal') {
      byProvider[event.provider] = (byProvider[event.provider] ?? 0) + 1;
      if (event.interval) byInterval[event.interval] = (byInterval[event.interval] ?? 0) + 1;
      addCents(revenueByDay.get(event.day)!, event.currency, event.amountCents);
      addCents(totalCents, event.currency, event.amountCents);
    }
  }
  const mrrCents: Record<string, number> = {};
  for (const sub of input.paidNow) {
    if (sub.trial || !sub.priceCents) continue;
    addCents(mrrCents, sub.currency, sub.interval === 'year' ? Math.round(sub.priceCents / 12) : sub.priceCents);
  }

  // Feature use.
  const featureDays = new Map(days.map((day) => [day, zeroKinds()]));
  const featureTotals = zeroKinds();
  for (const row of input.rows) {
    if (!inRange(row.day)) continue;
    featureDays.get(row.day)![row.kind] += row.count;
    featureTotals[row.kind] += row.count;
  }
  const activePeople = new Set(input.activity.filter((row) => inRange(row.day)).map((row) => row.userId)).size;

  return {
    from,
    to,
    funnel,
    channels,
    campaigns,
    retention,
    subscriptions: { days: days.map((day) => ({ day, ...byDay.get(day)! })), totals, byProvider, byInterval },
    revenue: {
      days: days.map((day) => ({ day, cents: revenueByDay.get(day)! })),
      totalCents,
      mrrCents,
      payingNow: input.paidNow.filter((sub) => !sub.trial).length,
      trialsNow: input.paidNow.filter((sub) => sub.trial).length,
    },
    features: { days: days.map((day) => ({ day, ...featureDays.get(day)! })), totals: featureTotals, activePeople },
  };
}
