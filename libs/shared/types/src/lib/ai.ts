/**
 * Spec 053: AI tiers, settings, allowances and usage. A person's tier (Trial, Free, Plus) decides
 * which models their AI uses and how much of it they get a month; the developer sets all of it in
 * Menu → AI settings. People see photos and a percentage, never tokens or model names.
 */
import type { MealGuessProvider } from './meal-guess';

export const AI_TIERS = ['trial', 'free', 'plus'] as const;
export type AiTier = (typeof AI_TIERS)[number];
export const AI_TIER_LABELS: Record<AiTier, string> = { trial: 'Plus trial', free: 'Free', plus: 'Plus' };

/** Where a person's Plus comes from. Payment providers write it; features only read the tier. */
export const ENTITLEMENT_SOURCES = ['trial', 'comp', 'stripe', 'paddle', 'apple', 'google'] as const;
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
  photosPerMonth: number;
  photosPerDay: number;
  /** Follow-ups after answering questions: free, but bounded per day. */
  followUpsPerDay: number;
  chatMessagesPerDay: number;
  /** Chat tokens a month (people see a percentage only). */
  chatTokensPerMonth: number;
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
  /** The month's AI budget in millionths of a dollar: past it, the fallback models. */
  budgetMicros: number;
  features: { mealGuess: boolean; questions: boolean; chat: boolean; labels: boolean };
}

export interface AiSettings {
  tiers: Record<AiTier, AiTierSettings>;
  /** A provider switched off, or past its monthly cap, is not used: the fallback model is. */
  providers: Record<MealGuessProvider, { enabled: boolean; monthlyCapMicros: number }>;
  trialDays: number;
  /** Plus's monthly price in cents, shown to buyers and used by the economics page (the provider holds the price charged: keep them equal). */
  plusPriceCents: { usd: number; eur: number };
  /** Plus's yearly price in cents, shown to buyers (LP-91). Absent in settings saved before it existed. */
  plusYearPriceCents?: { usd: number; eur: number };
  updatedAt?: string;
  updatedBy?: string;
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
  photos: { used: number; limit: number };
  /** Chat used, 0 to 1. Absent when this tier has no chat. */
  chat?: { usedShare: number };
  /** The month's AI is used up: the standard models until it resets. */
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
}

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
