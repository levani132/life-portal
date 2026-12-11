/**
 * Spec 053: AI tiers, settings, allowances and usage. A person's tier (Trial, Free, Plus) decides
 * which models their AI uses and how much of it they get a month; the developer sets all of it in
 * Menu → AI settings. People see photos and a percentage, never tokens or model names.
 */
import type { MealGuessProvider } from './meal-guess';

export const AI_TIERS = ['trial', 'free', 'plus'] as const;
export type AiTier = (typeof AI_TIERS)[number];
export const AI_TIER_LABELS: Record<AiTier, string> = { trial: 'Plus trial', free: 'Free', plus: 'Plus' };

/** Where a person's Plus comes from. Payment providers write it; features only read the tier. LP-279: `creator` is the developer's grant to an approved creator, worth exactly a paid Plus. */
export const ENTITLEMENT_SOURCES = ['trial', 'comp', 'creator', 'stripe', 'paddle', 'apple', 'google'] as const;
export type EntitlementSource = (typeof ENTITLEMENT_SOURCES)[number];

/** What the person sees about their plan. */
export interface MyPlan {
  tier: AiTier;
  source?: EntitlementSource;
  /** When Plus or the trial ends (YYYY-MM-DD), if it does. */
  until?: string;
  /** The free week has not been used and can be started now. */
  trialAvailable: boolean;
  trialDays: number;
  /** Whether to show the gentle "a free week is waiting" card now (a few times, spaced out). */
  offerTrialNow: boolean;
}

export const AI_EFFORTS = ['low', 'medium', 'high'] as const;
export type AiEffort = (typeof AI_EFFORTS)[number];

export interface AiTierSettings {
  /** The meal guess's model, and the one used once the month's budget is spent. */
  photoModel: string;
  photoFallbackModel: string;
  /** The AI chat's model, and its fallback. */
  chatModel: string;
  chatFallbackModel: string;
  /**
   * Meal photos a month and a day. `null` is no limit (LP-336: Plus and the trial); the hidden
   * hourly rate limit (`AiSettings.photosPerHour`) and the tier's budget still apply.
   */
  photosPerMonth: number | null;
  photosPerDay: number | null;
  /** Follow-ups after answering questions: free, but bounded per day. */
  followUpsPerDay: number;
  chatMessagesPerDay: number;
  /**
   * Spec 058: the coach's credits each month (reset on the 1st, no carry-over). Both coaches spend
   * them at their real cost; the head coach answers only while some are left.
   */
  creditsPerMonth: number;
  /** Spec 058: the assistant coach's own allowance a month, in credits, for when credits are gone. */
  assistantReserveCredits: number;
  /** The longest chat reply, in output tokens. */
  maxReplyTokens: number;
  /** How hard the model thinks before answering: more costs more and takes longer. */
  photoEffort: AiEffort;
  chatEffort: AiEffort;
  /**
   * The most web searches the coach may run for one message (0 = no web search). Each costs
   * about a cent and counts in the month's budget.
   */
  webSearchesPerMessage: number;
  /** Spec 058: the most database lookups (tool calls) the coach may make for one answer. */
  lookupsPerAnswer: number;
  /**
   * LP-336 follow-up: the hidden daily stop. Past this many photos read on the person's day, photos
   * pause until their next day, with the same neutral message as the hourly guard. Never shown,
   * never on the usage page. Accounts that reach it are listed for the developer. Per tier since
   * the trial's is lower (absent in settings saved before: the old global value, else the default).
   */
  photosHiddenPerDay: number;
  /** The month's photo budget in millionths of a dollar: past it, the photo fallback model (the chat runs on credits). */
  budgetMicros: number;
  features: { mealGuess: boolean; questions: boolean; chat: boolean; labels: boolean };
}

export interface AiSettings {
  tiers: Record<AiTier, AiTierSettings>;
  /** A provider switched off, or past its monthly cap, is not used: the fallback model is. */
  providers: Record<MealGuessProvider, { enabled: boolean; monthlyCapMicros: number }>;
  trialDays: number;
  /**
   * LP-336: the most photos the AI reads for one account in any rolling hour, every tier. A guard
   * against abuse, never an allowance: no screen shows it, counts it down or names the number.
   */
  photosPerHour: number;
  /** Plus's monthly price in cents, shown to buyers and used by the economics page (the provider holds the price charged: keep them equal). */
  plusPriceCents: { usd: number; eur: number };
  /** Plus's yearly price in cents, shown to buyers (LP-91). Absent in settings saved before it existed. */
  plusYearPriceCents?: { usd: number; eur: number };
  /** Spec 058: what one credit is worth in real AI cost, millionths of a dollar (never shown to people). */
  creditMicros: number;
  /** Spec 058: credits people on Plus can buy; each lasts 12 months. */
  topUpPacks: CreditPack[];
  updatedAt?: string;
  updatedBy?: string;
}

/** Spec 058: a top-up. The web charges `priceCents` through Paddle; the iPhone app sells `appleProductId` (a consumable). */
export interface CreditPack {
  /** Stable: kept on the purchases made with it. Lowercase letters, digits and dashes. */
  id: string;
  credits: number;
  priceCents: { usd: number; eur: number };
  appleProductId?: string;
}

/** Spec 058: the coach's credits, as people see them (derived on read, never stored). */
export interface AiCredits {
  /** This month's credits, and how many of them are left. */
  monthGrant: number;
  monthLeft: number;
  boughtLeft: number;
  left: number;
  nextExpiry?: { on: string; credits: number };
  /** The assistant coach's own monthly allowance, used once credits are gone. */
  reserve: { usedShare: number; available: boolean };
  resetsOn: string;
  /** Top-ups can be bought here (Plus, paid). */
  canBuy: boolean;
}

/** One change to the settings, for the history under them. */
export interface AiSettingsChange {
  at: string;
  by: string;
  summary: string;
}

export interface AiSettingsView extends AiSettings {
  history: AiSettingsChange[];
  /** This month's spend per provider so far (millionths of a dollar). */
  providerSpend: Record<MealGuessProvider, number>;
  keys: Record<MealGuessProvider, boolean>;
}

/** Menu → AI this month. */
export interface AiUsageMe {
  tier: AiTier;
  month: string;
  /** The first day of next month (YYYY-MM-DD). */
  resetsOn: string;
  /** `limit` is `null` when the tier has no monthly limit (no bar is shown). */
  photos: { used: number; limit: number | null };
  /** Spec 058: the coach's credits. Absent when this tier has no chat. */
  credits?: AiCredits;
  /** The month's photo budget is used up: the standard photo reader until it resets. */
  onStandard: boolean;
  plan: MyPlan;
}

/** Developer only: the AI economics page. */
export interface AiEconomics {
  month: string;
  tiers: {
    tier: AiTier;
    people: number;
    /** People who used any AI this month. */
    active: number;
    paying: number;
    /** Estimated, in cents: price × paying, less card or store fees. */
    revenueCents: number;
    /** Recorded AI cost this month, millionths of a dollar. */
    photoCostMicros: number;
    chatCostMicros: number;
    /** Spec 058: the chat's cost by coach (recorded from 2026-12-06; older chat is in neither). */
    headCostMicros: number;
    assistantCostMicros: number;
    /** Per active person. */
    averageCostMicros: number;
    worst5CostMicros: number;
  }[];
  /** Recorded spend by provider this month (the providers' own bills are the truth). */
  providers: Record<MealGuessProvider, number>;
  /** Quality: how often people change what the meal guess said, per model. */
  quality: { model: string; guesses: number; itemsShown: number; itemsRemoved: number; amountsChanged: number }[];
  /** People worth a look: top spenders, over budget, often at the daily cap, many failures. */
  people: { userId: string; name: string; tier: AiTier; costMicros: number; photos: number; chatMessages: number; failures: number; flags: string[] }[];
  /**
   * LP-336: accounts that reached the hidden daily stop (`photoStopPerDay` photos read on one day)
   * in the last 30 days, newest first, for a look.
   */
  photoFlags: { userId: string; name: string; tier: AiTier; day: string; photos: number }[];
  /** The hidden daily stop each tier's accounts are measured against (`photosHiddenPerDay`). */
  photoStopPerDay: Record<AiTier, number>;
}

/** LP-336: the hidden rate limit's default: photos in any rolling hour, per account. */
export const PHOTOS_PER_HOUR_DEFAULT = 10;
/** LP-336: the hidden daily stop's default (Plus and Free): photos read on one of the person's days. */
export const PHOTOS_HIDDEN_PER_DAY_DEFAULT = 100;
/** LP-336: the trial's hidden daily stop: half of Plus's, against trial farming. */
export const PHOTOS_HIDDEN_PER_DAY_TRIAL = 50;
/** LP-336: what a person sees at the hidden rate limit. Never a number. */
export const PHOTO_RATE_MESSAGE = 'Too many photos in a short time. Try again in a few minutes.';

/** LP-69: paying for Plus on the web (Stripe). */
export const BILLING_CURRENCIES = ['usd', 'eur'] as const;
export type BillingCurrency = (typeof BILLING_CURRENCIES)[number];
/** Which Paddle account a payment goes through (LP-94): real money, or the sandbox for the team's tests. */
export const BILLING_ENVIRONMENTS = ['live', 'sandbox'] as const;
export type BillingEnvironment = (typeof BILLING_ENVIRONMENTS)[number];
/** How often Plus is billed (LP-91). */
export const BILLING_INTERVALS = ['month', 'year'] as const;
export type BillingInterval = (typeof BILLING_INTERVALS)[number];
/** Plus's prices when nobody has set them: tax included (owner, 2026-12-01). */
export const PLUS_PRICE_DEFAULT = { month: { usd: 1199, eur: 1199 }, year: { usd: 7999, eur: 7999 } } as const;

export interface BillingStatus {
  /** Payments are configured: the "Get Plus" button can be shown. */
  available: boolean;
  /** Who takes the payment: Paddle (merchant of record) when set up, else Stripe. */
  provider?: 'paddle' | 'stripe';
  /** For Paddle.js in the browser: its public client token and whether it is the sandbox. */
  paddle?: { clientToken: string; sandbox: boolean; /** The person's Paddle customer, once they have one: for Paddle Retain. */ customerId?: string };
  /**
   * Only for the developer and the team (LP-94): which payments this account uses, and whether
   * both are set up so it can be switched. Everyone else pays for real and never sees this.
   */
  tester?: { environment: BillingEnvironment; canSwitch: boolean };
  /** Currencies with a monthly price, and the price in cents (from AI settings) for display. */
  prices: Partial<Record<BillingCurrency, number>>;
  /** Currencies that can also be paid yearly, and the yearly price in cents. */
  yearPrices: Partial<Record<BillingCurrency, number>>;
  subscription?: {
    status: string;
    /** Paid until (YYYY-MM-DD), the end of the current period. */
    until?: string;
    /** Cancelled: it ends on `until` and does not renew. */
    endsAtPeriodEnd: boolean;
    currency?: BillingCurrency;
    /** Billed monthly or yearly; absent on subscriptions from before the yearly plan. */
    interval?: BillingInterval;
  };
  /**
   * LP-71: RevenueCat's public SDK keys, for the app on each platform. Plus is sold in an app only
   * where its key is here (the stores allow no other payment there).
   */
  store?: { apple?: string; google?: string };
  /** Plus bought in the iPhone or Android app: managed in that store, never on the web. */
  storeSubscription?: StoreSubscription;
  /** Spec 058: the coach's top-ups (bought only on Plus; the app shows the store's own price). */
  creditPacks?: CreditPack[];
}

export type StoreSubscriptionStatus = 'active' | 'trialing' | 'past_due' | 'expired';

export interface StoreSubscription {
  store: 'apple' | 'google';
  status: StoreSubscriptionStatus;
  /** Paid until (YYYY-MM-DD). */
  until?: string;
  /** Cancelled in the store: it ends on `until` and does not renew. */
  endsAtPeriodEnd: boolean;
  interval: BillingInterval;
}

/** What "Get Plus" returns: Stripe's checkout page, or a Paddle transaction to open in its overlay. */
export type BillingCheckout = { url: string } | { transactionId: string };
