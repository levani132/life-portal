import {
  VISIT_PAGES,
  VISIT_SOURCES,
  type Arrival,
  type SiteCount,
  type VisitPage,
  type VisitSource,
  USAGE_KINDS,
  USAGE_RETENTION_STEPS,
  USAGE_RETENTION_WINDOW_DAYS,
  type UsageKind,
  type UsageRange,
  type UsageReport,
} from '@life-portal/shared-types';
import { addDays } from './dates';

/** One thing one person did on one day. The id is only used to count distinct people. */
export interface UsageEvent {
  userId: string;
  day: string;
  kind: UsageKind;
}

export interface UsageInput {
  today: string;
  range: UsageRange;
  totalAccounts: number;
  /** Accounts created in the look-back window: who, and the day. */
  signups: { userId: string; day: string }[];
  /** Activity in the look-back window. */
  events: UsageEvent[];
  /** LP-45: the daily counters (visits, where they came from, codes sent). */
  counts?: SiteCount[];
}

/**
 * LP-45: which public page a path is, or undefined for anything else (the app's own screens are
 * never counted).
 */
export function visitPage(pathname: string): VisitPage | undefined {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/') return 'home';
  if (path === '/pricing') return 'pricing';
  if (path === '/login') return 'login';
  if (path === '/register') return 'register';
  if (path === '/support') return 'support';
  if (path === '/for-trainers') return 'trainers';
  // LP-287: the creator join page.
  if (path === '/join') return 'join';
  if (['/terms', '/privacy', '/rules', '/refunds', '/delete-account'].includes(path)) return 'legal';
  if (/^\/(@|u\/)[^/]+$/.test(path)) return 'portal';
  if (/^\/posts\/[^/]+$/.test(path)) return 'post';
  return undefined;
}

const SEARCH = /(^|\.)(google|bing|duckduckgo|yahoo|yandex|ecosia|baidu|brave|startpage|qwant)\./;
const SOCIAL = /(^|\.)(facebook|fb|instagram|twitter|x|t|threads|tiktok|linkedin|reddit|pinterest|youtube|lnkd)\.(com|net|co|me|in)$/;
const MESSAGING = /(^|\.)(whatsapp|wa|telegram|t\.me|messenger|discord|slack|viber|signal)(\.|$)/;
const STORE = /(^|\.)(apps\.apple\.com|play\.google\.com)$/;

/**
 * LP-45: where a visit came from, from the referring host only (never a path or a query). Our own
 * host, or none, is a direct visit.
 */
export function visitSource(referrerHost: string | undefined, ownHosts: string[] = []): VisitSource {
  const host = (referrerHost ?? '').trim().toLowerCase().replace(/^www\./, '');
  if (!host || ownHosts.some((own) => host === own || host.endsWith(`.${own}`))) return 'direct';
  if (STORE.test(host)) return 'store';
  if (MESSAGING.test(host) || host === 't.me') return 'messaging';
  if (SEARCH.test(host)) return 'search';
  if (SOCIAL.test(host) || host === 't.co') return 'social';
  return 'other';
}

/**
 * The usage report: pure, with "today" passed in. It counts distinct people per day and per
 * window, and never returns an id.
 *
 * "Active" means the person did something that leaves a record: logged food or a weigh-in,
 * trained, posted, commented, liked or sent a message. Opening the app without doing anything
 * is not recorded anywhere, so it is not counted.
 */
export function usageReport(input: UsageInput): UsageReport {
  const { today, range } = input;
  const from = addDays(today, -(range - 1));
  const inRange = (day: string) => day >= from && day <= today;
  const since = (days: number) => addDays(today, -(days - 1));

  const byDay = new Map<string, Map<UsageKind | 'any', Set<string>>>();
  const mark = (day: string, kind: UsageKind | 'any', userId: string) => {
    let kinds = byDay.get(day);
    if (!kinds) byDay.set(day, (kinds = new Map()));
    let people = kinds.get(kind);
    if (!people) kinds.set(kind, (people = new Set()));
    people.add(userId);
  };
  /** Each person's days of activity, for "came back". */
  const lastActive = new Map<string, string>();
  for (const event of input.events) {
    if (event.day > today) continue;
    mark(event.day, event.kind, event.userId);
    mark(event.day, 'any', event.userId);
    if ((lastActive.get(event.userId) ?? '') < event.day) lastActive.set(event.userId, event.day);
  }

  const distinct = (fromDay: string, kind: UsageKind | 'any') => {
    const people = new Set<string>();
    for (const [day, kinds] of byDay) {
      if (day < fromDay || day > today) continue;
      for (const userId of kinds.get(kind) ?? []) people.add(userId);
    }
    return people;
  };
  const count = (day: string, kind: UsageKind | 'any') => byDay.get(day)?.get(kind)?.size ?? 0;

  const signupsByDay = new Map<string, number>();
  for (const signup of input.signups) signupsByDay.set(signup.day, (signupsByDay.get(signup.day) ?? 0) + 1);

  const days = Array.from({ length: range }, (_, index) => {
    const day = addDays(from, index);
    return {
      day,
      newAccounts: signupsByDay.get(day) ?? 0,
      active: count(day, 'any'),
      food: count(day, 'food'),
      training: count(day, 'training'),
      posted: count(day, 'post'),
    };
  });

  const newInRange = input.signups.filter((signup) => inRange(signup.day));
  const everActive = distinct('0000-00-00', 'any');
  const windowStart = addDays(today, -(USAGE_RETENTION_WINDOW_DAYS - 1));
  const retention = USAGE_RETENTION_STEPS.map((afterDays) => {
    const eligible = input.signups.filter((signup) => signup.day >= windowStart && addDays(signup.day, afterDays) <= today);
    const returned = eligible.filter((signup) => (lastActive.get(signup.userId) ?? '') >= addDays(signup.day, afterDays));
    return { afterDays, eligible: eligible.length, returned: returned.length };
  });

  return {
    range,
    today,
    totalAccounts: input.totalAccounts,
    newAccounts: newInRange.length,
    activeToday: count(today, 'any'),
    active7: distinct(since(7), 'any').size,
    active30: distinct(since(30), 'any').size,
    people: Object.fromEntries(USAGE_KINDS.map((kind) => [kind, distinct(from, kind).size])) as Record<UsageKind, number>,
    newAccountsActivated: newInRange.filter((signup) => everActive.has(signup.userId)).length,
    retention,
    days,
    ...siteFigures(input.counts ?? [], from, today, days.map((day) => day.day), newInRange.length, newInRange.filter((signup) => everActive.has(signup.userId)).length),
  };
}

/** LP-45: visits and the sign-up funnel from the daily counters, for the days in range. */
function siteFigures(counts: SiteCount[], from: string, today: string, dayList: string[], accounts: number, activated: number): Pick<UsageReport, 'visits' | 'signupFunnel'> {
  const inRange = counts.filter((row) => row.day >= from && row.day <= today);
  const sum = (metric: SiteCount['metric'], key?: string) => inRange.filter((row) => row.metric === metric && (key === undefined || row.key === key)).reduce((total, row) => total + row.count, 0);
  const visitsOn = new Map<string, number>();
  for (const row of inRange) if (row.metric === 'visit') visitsOn.set(row.day, (visitsOn.get(row.day) ?? 0) + row.count);
  return {
    visits: {
      total: sum('visit'),
      byPage: Object.fromEntries(VISIT_PAGES.map((page) => [page, sum('visit', page)])) as Record<VisitPage, number>,
      bySource: Object.fromEntries(VISIT_SOURCES.map((source) => [source, sum('source', source)])) as Record<VisitSource, number>,
      days: dayList.map((day) => ({ day, visits: visitsOn.get(day) ?? 0 })),
    },
    signupFunnel: { registerVisits: sum('visit', 'register'), codesSent: sum('codeSent'), accounts, activated },
  };
}

/** A campaign tag as kept: lower case, letters, digits, `.`, `_` and `-`, at most 40. */
export function cleanTag(value: string | null | undefined): string | undefined {
  const tag = (value ?? '').trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return tag || undefined;
}

/** `utm_medium` values that mean a paid ad. */
const PAID_MEDIUM = /^(cpc|ppc|cpm|paid|paid[-_]?social|paid[-_]?search|ads?|display|paidsocial)$/;

/**
 * Spec 059: where a visit came from, from the first page's address (its `utm_*` tags) and the
 * referring host: a paid ad when its medium says so, otherwise the referrer's group. Pure.
 */
export function arrivalFrom(search: string, referrerHost: string | undefined, ownHosts: string[] = []): Arrival {
  const params = new URLSearchParams(search);
  const source = cleanTag(params.get('utm_source'));
  const medium = cleanTag(params.get('utm_medium'));
  const campaign = cleanTag(params.get('utm_campaign'));
  const group: VisitSource = medium && PAID_MEDIUM.test(medium) ? 'paid' : visitSource(referrerHost, ownHosts);
  return { group, ...(source ? { source } : {}), ...(medium ? { medium } : {}), ...(campaign ? { campaign } : {}) };
}

/** The key a campaign is counted under: `source|campaign`, `-` for a missing part. */
export const campaignKey = (arrival: Pick<Arrival, 'source' | 'campaign'>) => `${arrival.source ?? '-'}|${arrival.campaign ?? '-'}`;

