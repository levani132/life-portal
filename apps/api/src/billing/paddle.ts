import { BadRequestException, ConflictException, Inject, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { BillingCurrency, BillingEnvironment, BillingInterval } from '@life-portal/shared-types';
import type { PaddleConfig } from '../config/configuration';
import { CONFIG, type AppConfig } from '../config/configuration';

/**
 * Paddle Billing, as a merchant of record (owner, 2026-12-01): Paddle sells Plus in its own
 * name, collects and pays VAT and sales tax everywhere, and pays the business out. Everything we
 * ask of Paddle is here, by plain HTTP, so tests can replace it.
 */

/** A subscription as Paddle's API returns it (the fields we read). */
export interface PaddleSubscription {
  id: string;
  status: 'active' | 'trialing' | 'past_due' | 'paused' | 'canceled' | string;
  customer_id: string;
  currency_code?: string;
  custom_data?: Record<string, unknown> | null;
  billing_cycle?: { interval: 'day' | 'week' | 'month' | 'year' | string; frequency: number } | null;
  current_billing_period?: { starts_at: string; ends_at: string } | null;
  scheduled_change?: { action: 'cancel' | 'pause' | 'resume' | string; effective_at: string } | null;
  canceled_at?: string | null;
  started_at?: string | null;
}

export interface PaddleEvent {
  event_id?: string;
  event_type?: string;
  occurred_at?: string;
  data?: {
    id?: string;
    subscription_id?: string | null;
    transaction_id?: string | null;
    custom_data?: Record<string, unknown> | null;
    /** On `adjustment.*` events: `refund`, `chargeback`, … and where it stands. */
    action?: string;
    status?: string;
    totals?: { total?: string } | null;
  } & Record<string, unknown>;
}

/**
 * LP-98: how long Plus stays on after a charge fails. Paddle keeps a subscription `past_due`
 * while it retries the card, for up to 30 days; treating all of that as paid gave a month of Plus
 * to anyone whose card passed the free week's check and then had no money.
 */
export const PAST_DUE_GRACE_DAYS = 3;

/**
 * The last day Plus is good for, from Paddle's word on a subscription (YYYY-MM-DD). Paid up:
 * the end of the period. Past due: a few days after the unpaid period began, never past its end;
 * a recovered payment makes the subscription `active` again and this moves back to the period's
 * end. `now` is passed in, for a subscription that names no period.
 */
export function plusUntil(subscription: PaddleSubscription, now: string): string | undefined {
  const end = subscription.current_billing_period?.ends_at?.slice(0, 10) ?? subscription.canceled_at?.slice(0, 10);
  if (subscription.status !== 'past_due') return end;
  const from = new Date(subscription.current_billing_period?.starts_at ?? now);
  from.setUTCDate(from.getUTCDate() + PAST_DUE_GRACE_DAYS);
  const grace = from.toISOString().slice(0, 10);
  return end && end < grace ? end : grace;
}

/**
 * LP-98: the proof that a purchase was started by our server for an account. Anyone holding the
 * public checkout token can open a checkout carrying any `custom_data`, so the account id in it
 * is believed only with this beside it: an HMAC of the id under a key only the server has.
 */
export function accountTag(key: string, userId: string): string {
  return createHmac('sha256', key).update(`paddle:account:${userId}`).digest('hex').slice(0, 32);
}

/** The account a purchase was made for, if its `custom_data` carries the server's tag for it. */
export function taggedAccount(customData: Record<string, unknown> | null | undefined, key: string): string | undefined {
  const userId = customData?.['userId'];
  const sig = customData?.['sig'];
  if (typeof userId !== 'string' || typeof sig !== 'string' || !/^[0-9a-f]{24}$/.test(userId)) return undefined;
  const expected = Buffer.from(accountTag(key, userId));
  const given = Buffer.from(sig);
  return given.length === expected.length && timingSafeEqual(given, expected) ? userId : undefined;
}

/** Spec 058: what the server promised for a top-up, signed so a checkout made elsewhere cannot claim it. */
export interface CreditOrder {
  userId: string;
  packId: string;
  credits: number;
  currency: BillingCurrency;
  cents: number;
}

export function creditTag(key: string, order: CreditOrder): string {
  return createHmac('sha256', key).update(`paddle:credits:${order.userId}:${order.packId}:${order.credits}:${order.currency}:${order.cents}`).digest('hex').slice(0, 32);
}

/** The top-up a transaction's `custom_data` carries, if the server signed it. */
export function taggedCreditOrder(customData: Record<string, unknown> | null | undefined, key: string): CreditOrder | undefined {
  if (customData?.['kind'] !== 'credits') return undefined;
  const order = { userId: customData['userId'], packId: customData['packId'], credits: customData['credits'], currency: customData['currency'], cents: customData['cents'] };
  if (typeof order.userId !== 'string' || !/^[0-9a-f]{24}$/.test(order.userId) || typeof order.packId !== 'string') return undefined;
  if (!Number.isInteger(order.credits) || !Number.isInteger(order.cents) || (order.currency !== 'usd' && order.currency !== 'eur')) return undefined;
  const checked = order as CreditOrder;
  const sig = customData['sig'];
  if (typeof sig !== 'string') return undefined;
  const expected = Buffer.from(creditTag(key, checked));
  const given = Buffer.from(sig);
  return given.length === expected.length && timingSafeEqual(given, expected) ? checked : undefined;
}

/** A transaction as Paddle's API returns it (the fields a top-up needs). */
export interface PaddleTransaction {
  id: string;
  status: 'draft' | 'ready' | 'billed' | 'paid' | 'completed' | 'canceled' | 'past_due' | string;
  currency_code?: string;
  custom_data?: Record<string, unknown> | null;
  subscription_id?: string | null;
  billed_at?: string | null;
  created_at?: string;
  details?: { totals?: { total?: string } };
}

/** How old a webhook's signed time may be: Paddle retries with a fresh signature. */
const SIGNATURE_TOLERANCE_SECONDS = 300;

/**
 * Paddle's webhook signature: `Paddle-Signature: ts=<unix seconds>;h1=<hex HMAC-SHA256 of
 * "<ts>:<raw body>" with the endpoint's secret>`. Pure, so it is tested on its own.
 */
export function verifyPaddleSignature(raw: Buffer, header: string, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): boolean {
  const parts = Object.fromEntries(
    header.split(';').map((part) => {
      const at = part.indexOf('=');
      return [part.slice(0, at).trim(), part.slice(at + 1).trim()];
    }),
  );
  const ts = Number(parts['ts']);
  const given = parts['h1'];
  if (!Number.isFinite(ts) || !given || !/^[0-9a-f]+$/i.test(given)) return false;
  if (Math.abs(nowSeconds - ts) > SIGNATURE_TOLERANCE_SECONDS) return false;
  const expected = createHmac('sha256', secret).update(`${ts}:`).update(raw).digest('hex');
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(given, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

@Injectable()
export class PaddleGateway {
  private readonly logger = new Logger(PaddleGateway.name);
  constructor(@Inject(CONFIG) private readonly config: AppConfig) {}

  /** Either account is set up. */
  get configured(): boolean {
    return !!(this.config.paddle || this.config.paddleSandbox);
  }

  /** That account's settings: live is what everyone pays through, the sandbox is the team's. */
  settings(env: BillingEnvironment): PaddleConfig | undefined {
    return env === 'sandbox' ? this.config.paddleSandbox : this.config.paddle;
  }

  private async call<T>(method: 'GET' | 'POST' | 'PATCH', path: string, body?: unknown, env: BillingEnvironment = 'live'): Promise<T> {
    const paddle = this.settings(env);
    const base = paddle?.sandbox ? 'https://sandbox-api.paddle.com' : 'https://api.paddle.com';
    if (!paddle) throw new ServiceUnavailableException({ code: 'BILLING_OFF', message: 'Paying for Plus is not open yet.' });
    let response: Response;
    try {
      response = await fetch(`${base}${path}`, {
        method,
        headers: { authorization: `Bearer ${paddle.apiKey}`, 'content-type': 'application/json' },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new ServiceUnavailableException('Paddle could not be reached. Try again in a minute.');
    }
    const json = (await response.json().catch(() => ({}))) as { data?: T; error?: { code?: string; detail?: string } };
    if (!response.ok || !json.data) {
      this.logger.warn(`Paddle ${method} ${path.split('/')[1]} answered ${response.status}: ${json.error?.code ?? ''} ${(json.error?.detail ?? '').slice(0, 200)}`);
      throw new ServiceUnavailableException('Paddle refused that just now. Try again in a minute.');
    }
    return json.data;
  }

  /**
   * A transaction for one month of Plus, with the account id in `custom_data` (set here, never by
   * the browser); Paddle copies it to the subscription. The browser opens it in Paddle's checkout.
   */
  async createTransaction(priceId: string, userId: string, customerId?: string, trialDays?: number, env: BillingEnvironment = 'live'): Promise<string> {
    const data = await this.call<{ id: string }>(
      'POST',
      '/transactions',
      {
        items: [trialDays ? { price: await this.trialPrice(priceId, trialDays, env), quantity: 1 } : { price_id: priceId, quantity: 1 }],
        custom_data: { userId, sig: accountTag(this.config.jwtSecret, userId) },
        ...(customerId ? { customer_id: customerId } : {}),
      },
      env,
    );
    return data.id;
  }

  /**
   * Spec 058: a one-off transaction for a top-up, priced from AI settings as a non-catalogue item
   * (so the developer sets packs without touching Paddle). The order is signed into `custom_data`;
   * credits are granted only when Paddle's webhook says it is paid and the transaction, re-read
   * here, carries that signature and at least the promised amount.
   */
  async createCreditTransaction(order: CreditOrder, customerId?: string, env: BillingEnvironment = 'live'): Promise<string> {
    const data = await this.call<{ id: string }>(
      'POST',
      '/transactions',
      {
        currency_code: order.currency.toUpperCase(),
        items: [
          {
            quantity: 1,
            price: {
              description: `${order.credits} coach credits`,
              name: `${order.credits} coach credits`,
              unit_price: { amount: String(order.cents), currency_code: order.currency.toUpperCase() },
              product: { name: 'LifePortal coach credits', description: 'Credits for the AI coach, good for 12 months.', tax_category: 'standard' },
            },
          },
        ],
        custom_data: { kind: 'credits', ...order, sig: creditTag(this.config.jwtSecret, order) },
        ...(customerId ? { customer_id: customerId } : {}),
      },
      env,
    );
    return data.id;
  }

  transaction(id: string, env: BillingEnvironment = 'live'): Promise<PaddleTransaction> {
    return this.call<PaddleTransaction>('GET', `/transactions/${encodeURIComponent(id)}`, undefined, env);
  }

  /**
   * The same price with a free trial in front (owner, 2026-12-01): Paddle takes the card at the
   * start, charges nothing, and bills the first month when the trial ends unless it was cancelled.
   * A trial belongs to a price in Paddle, so this is the catalogue price copied with the trial
   * added (a "custom" price), which keeps one price per currency and the trial's length in AI
   * settings.
   */
  private async trialPrice(priceId: string, trialDays: number, env: BillingEnvironment): Promise<Record<string, unknown>> {
    const price = await this.call<{ product_id: string; name?: string | null; unit_price: unknown; billing_cycle: unknown; tax_mode?: string; quantity?: unknown }>(
      'GET',
      `/prices/${encodeURIComponent(priceId)}`,
      undefined,
      env,
    );
    return {
      product_id: price.product_id,
      description: `Plus with ${trialDays} free days`,
      ...(price.name ? { name: price.name } : {}),
      unit_price: price.unit_price,
      billing_cycle: price.billing_cycle,
      ...(price.tax_mode ? { tax_mode: price.tax_mode } : {}),
      ...(price.quantity ? { quantity: price.quantity } : {}),
      trial_period: { interval: 'day', frequency: trialDays, requires_payment_method: true },
    };
  }

  private readonly amounts = new Map<string, { at: number; cents: number }>();

  /**
   * What a catalogue price charges, in cents, as Paddle has it (LP-93): the figure the app shows
   * a buyer, so the price on the button can never differ from the price in the checkout. Kept for
   * ten minutes. `undefined` when Paddle cannot be asked just now; the caller falls back to the
   * figure in AI settings.
   */
  async priceCents(priceId: string, env: BillingEnvironment = 'live'): Promise<number | undefined> {
    const key = `${env}:${priceId}`;
    const kept = this.amounts.get(key);
    if (kept && Date.now() - kept.at < 600_000) return kept.cents;
    try {
      const price = await this.call<{ unit_price?: { amount?: string } }>('GET', `/prices/${encodeURIComponent(priceId)}`, undefined, env);
      const cents = Number(price.unit_price?.amount);
      if (!Number.isInteger(cents) || cents < 0) return kept?.cents;
      this.amounts.set(key, { at: Date.now(), cents });
      return cents;
    } catch {
      return kept?.cents;
    }
  }

  subscription(id: string, env: BillingEnvironment = 'live'): Promise<PaddleSubscription> {
    return this.call<PaddleSubscription>('GET', `/subscriptions/${encodeURIComponent(id)}`, undefined, env);
  }

  /** What a payment came to, in cents, as Paddle has it: to tell a full refund from a partial one. */
  async transactionTotal(id: string, env: BillingEnvironment = 'live'): Promise<number | undefined> {
    const transaction = await this.call<{ details?: { totals?: { total?: string } } }>('GET', `/transactions/${encodeURIComponent(id)}`, undefined, env);
    const total = Number(transaction.details?.totals?.total);
    return Number.isFinite(total) ? total : undefined;
  }

  /** Paddle's own page for the person: card, invoices, cancelling. */
  async portal(customerId: string, subscriptionId?: string, env: BillingEnvironment = 'live'): Promise<string> {
    const data = await this.call<{ urls: { general: { overview: string } } }>(
      'POST',
      `/customers/${encodeURIComponent(customerId)}/portal-sessions`,
      { ...(subscriptionId ? { subscription_ids: [subscriptionId] } : {}) },
      env,
    );
    return data.urls.general.overview;
  }

  /**
   * Take back a cancellation that has not happened yet (LP-92): Paddle keeps a cancel as a
   * scheduled change until the period ends, and removing it lets the subscription renew as before.
   * A subscription that has already ended cannot be brought back; that is a new purchase.
   */
  keep(id: string, env: BillingEnvironment = 'live'): Promise<PaddleSubscription> {
    return this.call<PaddleSubscription>('PATCH', `/subscriptions/${encodeURIComponent(id)}`, { scheduled_change: null }, env);
  }

  async cancelNow(id: string, env: BillingEnvironment = 'live'): Promise<void> {
    await this.call('POST', `/subscriptions/${encodeURIComponent(id)}/cancel`, { effective_from: 'immediately' }, env);
  }

  /**
   * Which account signed a webhook (LP-94): both post to the same address, each with its own
   * secret, so the secret that verifies says where the event came from. `undefined`: neither.
   */
  verify(raw: Buffer, header: string): BillingEnvironment | undefined {
    for (const env of ['live', 'sandbox'] as const) {
      const secret = this.settings(env)?.webhookSecret;
      if (secret && verifyPaddleSignature(raw, header, secret)) return env;
    }
    return undefined;
  }
}

/** The price for a currency, or a 400 saying it is not sold in that currency. */
export function paddlePrice(config: AppConfig, currency: BillingCurrency, interval: BillingInterval = 'month', env: BillingEnvironment = 'live'): string {
  const paddle = env === 'sandbox' ? config.paddleSandbox : config.paddle;
  const price = interval === 'year' ? paddle?.yearPrices?.[currency] : paddle?.prices[currency];
  if (!price) throw new BadRequestException({ code: 'BILLING_OFF', message: interval === 'year' ? 'Plus cannot be paid yearly in that currency yet.' : 'Plus cannot be bought in that currency yet.' });
  return price;
}

export const alreadySubscribed = () => new ConflictException({ code: 'ALREADY_SUBSCRIBED', message: 'You already have Plus. Manage it from the same place.' });
export const trialUsed = () => new BadRequestException({ code: 'TRIAL_USED', message: 'The free week has already been used on this account.' });
/**
 * Which Paddle account a person pays through (LP-94), or none. Everyone pays for real. The
 * developer and the team test in the sandbox when it is set up, unless they chose real payments;
 * nobody else can ever reach the sandbox, where a test card would buy Plus for nothing.
 */
export function billingEnvironment(input: { live: boolean; sandbox: boolean; tester: boolean; prefersLive?: boolean }): BillingEnvironment | undefined {
  if (input.tester && input.sandbox && !(input.prefersLive && input.live)) return 'sandbox';
  return input.live ? 'live' : undefined;
}

export const notEnding = () => new ConflictException({ code: 'NOT_ENDING', message: 'Your subscription is not set to end.' });
export const noSubscription = () => new NotFoundException('There is no subscription to manage.');
