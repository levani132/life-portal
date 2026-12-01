import { createHmac } from 'node:crypto';
import type { AppConfig } from '../config/configuration';
import { PaddleGateway, verifyPaddleSignature } from './paddle';

const secret = 'pdl_ntfset_test';
const body = Buffer.from('{"event_type":"subscription.created","data":{"id":"sub_01"}}');
const sign = (ts: number, raw = body) => `ts=${ts};h1=${createHmac('sha256', secret).update(`${ts}:`).update(raw).digest('hex')}`;

describe('Paddle webhook signatures', () => {
  const now = 1_800_000_000;
  it('accepts a body signed with the secret, within five minutes', () => {
    expect(verifyPaddleSignature(body, sign(now - 10), secret, now)).toBe(true);
  });
  it('refuses another body, another secret, an old signature, or nonsense', () => {
    expect(verifyPaddleSignature(Buffer.from('{"event_type":"x"}'), sign(now), secret, now)).toBe(false);
    expect(verifyPaddleSignature(body, sign(now), 'other', now)).toBe(false);
    expect(verifyPaddleSignature(body, sign(now - 301), secret, now)).toBe(false);
    expect(verifyPaddleSignature(body, 'ts=abc;h1=zz', secret, now)).toBe(false);
    expect(verifyPaddleSignature(body, '', secret, now)).toBe(false);
  });
});

describe('A Paddle transaction', () => {
  const config = { paddle: { apiKey: 'pdl_sdbx_apikey', webhookSecret: secret, clientToken: 'test_token', prices: { usd: 'pri_usd' }, sandbox: true } } as unknown as AppConfig;
  const catalogue = { product_id: 'pro_plus', name: 'Monthly', unit_price: { amount: '500', currency_code: 'USD' }, billing_cycle: { interval: 'month', frequency: 1 }, tax_mode: 'location', quantity: { minimum: 1, maximum: 1 } };
  const sent: { method: string; url: string; body?: Record<string, unknown> }[] = [];
  const realFetch = global.fetch;
  beforeEach(() => {
    sent.length = 0;
    global.fetch = (async (url: string, init: { method: string; body?: string }) => {
      sent.push({ method: init.method, url, ...(init.body ? { body: JSON.parse(init.body) as Record<string, unknown> } : {}) });
      return { ok: true, status: 200, json: async () => ({ data: init.method === 'GET' ? catalogue : { id: 'txn_01' } }) };
    }) as unknown as typeof fetch;
  });
  afterAll(() => {
    global.fetch = realFetch;
  });

  it('pays the catalogue price at once when no free week is asked for', async () => {
    expect(await new PaddleGateway(config).createTransaction('pri_usd', 'u1', 'ctm_1')).toBe('txn_01');
    expect(sent).toEqual([
      { method: 'POST', url: 'https://sandbox-api.paddle.com/transactions', body: { items: [{ price_id: 'pri_usd', quantity: 1 }], custom_data: { userId: 'u1' }, customer_id: 'ctm_1' } },
    ]);
  });

  it('puts a free week that needs a card in front of the same price', async () => {
    await new PaddleGateway(config).createTransaction('pri_usd', 'u1', undefined, 7);
    expect(sent.map((call) => `${call.method} ${call.url}`)).toEqual(['GET https://sandbox-api.paddle.com/prices/pri_usd', 'POST https://sandbox-api.paddle.com/transactions']);
    expect(sent[1]?.body).toEqual({
      items: [{ quantity: 1, price: { ...catalogue, description: 'Plus with 7 free days', trial_period: { interval: 'day', frequency: 7, requires_payment_method: true } } }],
      custom_data: { userId: 'u1' },
    });
  });

  it('reads what a price charges from Paddle, keeps it, and answers nothing when Paddle cannot be asked', async () => {
    const gateway = new PaddleGateway(config);
    expect(await gateway.priceCents('pri_usd')).toBe(500);
    expect(await gateway.priceCents('pri_usd')).toBe(500);
    expect(sent).toHaveLength(1);
    global.fetch = (async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    expect(await gateway.priceCents('pri_other')).toBeUndefined();
    // The kept figure still answers.
    expect(await gateway.priceCents('pri_usd')).toBe(500);
  });
});
