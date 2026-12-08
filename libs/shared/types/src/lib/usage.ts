/**
 * Numbers: how the app is used, for the developer (roadmap step 3). Totals only, computed on
 * read from records the app already stores. Nothing here names or identifies a person.
 */
export const USAGE_RANGES = [7, 30, 90] as const;
export type UsageRange = (typeof USAGE_RANGES)[number];

/** What a person did on a day. `social`: commented, liked or sent a message. */
export const USAGE_KINDS = ['food', 'training', 'weight', 'post', 'social'] as const;
export type UsageKind = (typeof USAGE_KINDS)[number];

export interface UsageDay {
  day: string;
  /** Accounts created that day. */
  newAccounts: number;
  /** People who did at least one thing that day. */
  active: number;
  /** People who logged food, trained, or posted that day. */
  food: number;
  training: number;
  posted: number;
}

export interface UsageRetention {
  /** Days since the account was created. */
  afterDays: number;
  /** Accounts old enough to be counted (created in the look-back window, at least `afterDays` ago). */
  eligible: number;
  /** Of those, how many did something on that day or later. */
  returned: number;
}

export interface UsageReport {
  range: UsageRange;
  today: string;
  /** Every account that exists, suspended ones included. */
  totalAccounts: number;
  newAccounts: number;
  /** People active today, in the last 7 days and in the last 30 days (each ending today). */
  activeToday: number;
  active7: number;
  active30: number;
  /** People who did each thing at least once in the range. */
  people: Record<UsageKind, number>;
  /** Of the accounts created in the range, how many did anything at all. */
  newAccountsActivated: number;
  retention: UsageRetention[];
  days: UsageDay[];
  /** LP-45: visits to the public pages in the range (no cookie, no person). */
  visits: UsageVisits;
  /** LP-45: where sign-up loses people, in the range. */
  signupFunnel: UsageSignupFunnel;
}

/**
 * LP-45: the public pages a visit is counted for. Anything else (the app's own screens) is never
 * counted: what a signed-in person looks at is not recorded.
 */
export const VISIT_PAGES = ['home', 'pricing', 'login', 'register', 'support', 'legal', 'portal', 'post', 'trainers', 'join'] as const;
export type VisitPage = (typeof VISIT_PAGES)[number];

/** Where a visit came from, as a group; the referring address itself is never stored. */
export const VISIT_SOURCES = ['direct', 'search', 'social', 'messaging', 'store', 'paid', 'other'] as const;
export type VisitSource = (typeof VISIT_SOURCES)[number];

export interface UsageVisits {
  /** Page views of the public pages. */
  total: number;
  byPage: Record<VisitPage, number>;
  /** Where the first page of each visit came from. */
  bySource: Record<VisitSource, number>;
  days: { day: string; visits: number }[];
}

export interface UsageSignupFunnel {
  /** Views of the sign-up page. */
  registerVisits: number;
  /** Sign-up codes emailed to new addresses. */
  codesSent: number;
  /** Accounts created (the code was entered). */
  accounts: number;
  /** Of those, how many did anything. */
  activated: number;
}

/** LP-45: one daily counter (`site_counts_daily`): a day, what, a bounded key, how many. */
export const SITE_COUNT_METRICS = ['visit', 'source', 'codeSent', 'campaign'] as const;
export type SiteCountMetric = (typeof SITE_COUNT_METRICS)[number];
export interface SiteCount {
  day: string;
  metric: SiteCountMetric;
  key: string;
  count: number;
}

/** How far back accounts are looked at for retention. */
export const USAGE_RETENTION_WINDOW_DAYS = 90;
export const USAGE_RETENTION_STEPS = [1, 7, 30] as const;

/**
 * Spec 059 (FR-005): where an account came from, kept with it (owner, 2026-12-07): the first public
 * page's source group and its campaign tags, in short safe forms. Never shown per person; deleted
 * with the account; on the privacy page.
 */
export interface Arrival {
  group: VisitSource;
  source?: string;
  medium?: string;
  campaign?: string;
}


/** Spec 059: what happened to a subscription, as counted (no person). */
export const SUBSCRIPTION_EVENT_KINDS = ['trial', 'paid', 'renewal', 'cancelled', 'ended', 'refund'] as const;
export type SubscriptionEventKind = (typeof SUBSCRIPTION_EVENT_KINDS)[number];
/** Where a subscription is paid. */
export type SubscriptionProvider = 'paddle' | 'stripe' | 'apple' | 'google';
