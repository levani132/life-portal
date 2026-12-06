import { Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { BillingInterval, StoreSubscriptionStatus } from '@life-portal/shared-types';
import { CONFIG, type AppConfig } from '../config/configuration';

/**
 * LP-71: Plus bought in the iPhone and Android apps. The App Store and Google Play take the
 * payment; RevenueCat checks their receipts and keeps the subscription. We never trust what a
 * webhook or the app says about it: both only make the server read the person's subscriber from
 * RevenueCat (`GET /v1/subscribers/:id`, with the secret key), as Paddle's webhook re-reads.
 */

/** The parts of RevenueCat's subscriber we read (REST API v1). */
export interface RevenueCatSubscriber {
  entitlements?: Record<string, { expires_date?: string | null; grace_period_expires_date?: string | null; product_identifier?: string; purchase_date?: string }>;
  subscriptions?: Record<
    string,
    {
      expires_date?: string | null;
      grace_period_expires_date?: string | null;
      purchase_date?: string;
      period_type?: string;
      store?: string;
      is_sandbox?: boolean;
      unsubscribe_detected_at?: string | null;
      billing_issues_detected_at?: string | null;
      refunded_at?: string | null;
    }
  >;
  /** Spec 058: one-off purchases (the coach's credits), by product: each purchase once. */
  non_subscriptions?: Record<string, { id?: string; store_transaction_id?: string; purchase_date?: string; store?: string; is_sandbox?: boolean; refunded_at?: string | null }[]>;
}

/** Spec 058: a top-up bought in a store, as RevenueCat lists it. */
export interface StoreCreditPurchase {
  purchaseId: string;
  packId: string;
  credits: number;
  boughtOn: string;
  sandbox: boolean;
  refunded: boolean;
}

/**
 * The person's App Store top-ups: every one-off purchase of a pack's product. A purchase is known
 * by the store's transaction id, so it grants once however often it is read.
 */
export function storeCreditPurchases(subscriber: RevenueCatSubscriber | undefined, packs: { id: string; credits: number; appleProductId?: string }[], now: Date): StoreCreditPurchase[] {
  const out: StoreCreditPurchase[] = [];
  for (const pack of packs) {
    if (!pack.appleProductId) continue;
    for (const purchase of subscriber?.non_subscriptions?.[pack.appleProductId] ?? []) {
      const purchaseId = purchase.store_transaction_id ?? purchase.id;
      if (!purchaseId || STORES[purchase.store ?? ''] !== 'apple') continue;
      out.push({
        purchaseId: String(purchaseId),
        packId: pack.id,
        credits: pack.credits,
        boughtOn: (purchase.purchase_date ?? now.toISOString()).slice(0, 10),
        sandbox: purchase.is_sandbox === true,
        refunded: !!purchase.refunded_at,
      });
    }
  }
  return out;
}

export type StoreName = 'apple' | 'google';
const STORES: Record<string, StoreName> = { app_store: 'apple', mac_app_store: 'apple', play_store: 'google' };

/** What a subscriber means for Plus, as of `now`. */
export interface StoreState {
  store: StoreName;
  productId: string;
  /** Plus is on: the entitlement has not expired (a store's grace period included). */
  paid: boolean;
  status: StoreSubscriptionStatus;
  /** Plus until this day (YYYY-MM-DD). */
  until?: string;
  /** Cancelled in the store: it ends on `until` and does not renew. */
  endsAtPeriodEnd: boolean;
  interval: BillingInterval;
  sandbox: boolean;
  /** In the store's free week: the day it started, so the web's free week counts as used too. */
  trialStartedOn?: string;
}

const day = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : undefined);
const later = (a: string | null | undefined, b: string | null | undefined) => (!a ? b : !b ? a : a > b ? a : b);

/**
 * The person's Plus from the stores, or undefined when no App Store or Play subscription ever gave
 * the entitlement (a RevenueCat promotional grant or a web purchase is not ours to read here).
 * Pure: `now` is explicit.
 */
export function storeState(subscriber: RevenueCatSubscriber | undefined, entitlement: string, now: Date): StoreState | undefined {
  const granted = subscriber?.entitlements?.[entitlement];
  const productId = granted?.product_identifier;
  const subscription = productId ? subscriber?.subscriptions?.[productId] : undefined;
  const store = subscription?.store ? STORES[subscription.store] : undefined;
  if (!granted || !productId || !subscription || !store) return undefined;
  // A store's grace period (a failed renewal it is still retrying) keeps Plus to its end.
  const ends = later(later(granted.expires_date, granted.grace_period_expires_date), subscription.grace_period_expires_date);
  const refunded = !!subscription.refunded_at;
  const paid = !refunded && (granted.expires_date === null || (!!ends && new Date(ends).getTime() > now.getTime()));
  const billingIssue = !!subscription.billing_issues_detected_at;
  const trial = subscription.period_type === 'trial';
  return {
    store,
    productId,
    paid,
    status: !paid ? 'expired' : billingIssue ? 'past_due' : trial ? 'trialing' : 'active',
    ...(day(ends) ? { until: day(ends) } : {}),
    endsAtPeriodEnd: !!subscription.unsubscribe_detected_at,
    interval: /year|annual/i.test(productId) ? 'year' : 'month',
    sandbox: subscription.is_sandbox === true,
    ...(trial && day(subscription.purchase_date) ? { trialStartedOn: day(subscription.purchase_date) } : {}),
  };
}

/** Everything we ask of RevenueCat, in one place, so tests can replace it. */
@Injectable()
export class RevenueCatGateway {
  constructor(@Inject(CONFIG) private readonly config: AppConfig) {}

  private key(): string {
    const key = this.config.revenueCat?.secretKey;
    if (!key) throw new ServiceUnavailableException({ code: 'BILLING_OFF', message: 'In-app purchases are not set up.' });
    return key;
  }

  private url(appUserId: string) {
    return `https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(appUserId)}`;
  }

  /** The person's subscriber. RevenueCat makes an empty one for an id it does not know yet. */
  async subscriber(appUserId: string): Promise<RevenueCatSubscriber> {
    const response = await fetch(this.url(appUserId), { headers: { authorization: `Bearer ${this.key()}`, accept: 'application/json' }, signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new ServiceUnavailableException(`RevenueCat answered ${response.status}.`);
    return ((await response.json()) as { subscriber?: RevenueCatSubscriber }).subscriber ?? {};
  }

  /**
   * Deleting an account: RevenueCat forgets the person (their id and purchase history). It cannot
   * cancel a store subscription; only the person can, in the store (the deletion page says so).
   */
  async forget(appUserId: string): Promise<void> {
    const response = await fetch(this.url(appUserId), { method: 'DELETE', headers: { authorization: `Bearer ${this.key()}` }, signal: AbortSignal.timeout(15_000) });
    if (!response.ok && response.status !== 404) throw new ServiceUnavailableException(`RevenueCat answered ${response.status}.`);
  }
}
