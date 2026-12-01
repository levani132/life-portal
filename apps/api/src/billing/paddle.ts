import { BadRequestException, ConflictException, Inject, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { BillingCurrency } from '@life-portal/shared-types';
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
  current_billing_period?: { starts_at: string; ends_at: string } | null;
  scheduled_change?: { action: 'cancel' | 'pause' | 'resume' | string; effective_at: string } | null;
  canceled_at?: string | null;
}

export interface PaddleEvent {
  event_id?: string;
  event_type?: string;
  occurred_at?: string;
  data?: { id?: string; subscription_id?: string | null; custom_data?: Record<string, unknown> | null } & Record<string, unknown>;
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

  get configured(): boolean {
    return !!this.config.paddle;
  }

  private get base(): string {
    return this.config.paddle?.sandbox ? 'https://sandbox-api.paddle.com' : 'https://api.paddle.com';
  }

  private async call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    const paddle = this.config.paddle;
    if (!paddle) throw new ServiceUnavailableException({ code: 'BILLING_OFF', message: 'Paying for Plus is not open yet.' });
    let response: Response;
    try {
      response = await fetch(`${this.base}${path}`, {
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
  async createTransaction(priceId: string, userId: string, customerId?: string): Promise<string> {
    const data = await this.call<{ id: string }>('POST', '/transactions', {
      items: [{ price_id: priceId, quantity: 1 }],
      custom_data: { userId },
      ...(customerId ? { customer_id: customerId } : {}),
    });
    return data.id;
  }

  subscription(id: string): Promise<PaddleSubscription> {
    return this.call<PaddleSubscription>('GET', `/subscriptions/${encodeURIComponent(id)}`);
  }

  /** Paddle's own page for the person: card, invoices, cancelling. */
  async portal(customerId: string, subscriptionId?: string): Promise<string> {
    const data = await this.call<{ urls: { general: { overview: string } } }>('POST', `/customers/${encodeURIComponent(customerId)}/portal-sessions`, {
      ...(subscriptionId ? { subscription_ids: [subscriptionId] } : {}),
    });
    return data.urls.general.overview;
  }

  async cancelNow(id: string): Promise<void> {
    await this.call('POST', `/subscriptions/${encodeURIComponent(id)}/cancel`, { effective_from: 'immediately' });
  }

  verify(raw: Buffer, header: string): boolean {
    return !!this.config.paddle && verifyPaddleSignature(raw, header, this.config.paddle.webhookSecret);
  }
}

/** The price for a currency, or a 400 saying it is not sold in that currency. */
export function paddlePrice(config: AppConfig, currency: BillingCurrency): string {
  const price = config.paddle?.prices[currency];
  if (!price) throw new BadRequestException({ code: 'BILLING_OFF', message: 'Plus cannot be bought in that currency yet.' });
  return price;
}

export const alreadySubscribed = () => new ConflictException({ code: 'ALREADY_SUBSCRIBED', message: 'You already have Plus. Manage it from the same place.' });
export const noSubscription = () => new NotFoundException('There is no subscription to manage.');
