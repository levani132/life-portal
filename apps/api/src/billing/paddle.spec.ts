import { createHmac } from 'node:crypto';
import type { AppConfig } from '../config/configuration';
import { paddleConfigs } from '../config/configuration';
import { accountTag, billingEnvironment, PaddleGateway, plusUntil, taggedAccount, verifyPaddleSignature, type PaddleSubscription , creditTag, taggedCreditOrder } from './paddle';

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
  const config = { jwtSecret: 'k'.repeat(32), paddle: { apiKey: 'pdl_sdbx_apikey', webhookSecret: secret, clientToken: 'test_token', prices: { usd: 'pri_usd' }, sandbox: true } } as unknown as AppConfig;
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
      { method: 'POST', url: 'https://sandbox-api.paddle.com/transactions', body: { items: [{ price_id: 'pri_usd', quantity: 1 }], custom_data: { userId: 'u1', sig: accountTag('k'.repeat(32), 'u1') }, customer_id: 'ctm_1' } },
    ]);
  });

  it('puts a free week that needs a card in front of the same price', async () => {
    await new PaddleGateway(config).createTransaction('pri_usd', 'u1', undefined, 7);
    expect(sent.map((call) => `${call.method} ${call.url}`)).toEqual(['GET https://sandbox-api.paddle.com/prices/pri_usd', 'POST https://sandbox-api.paddle.com/transactions']);
    expect(sent[1]?.body).toEqual({
      items: [{ quantity: 1, price: { ...catalogue, description: 'Plus with 7 free days', trial_period: { interval: 'day', frequency: 7, requires_payment_method: true } } }],
      custom_data: { userId: 'u1', sig: accountTag('k'.repeat(32), 'u1') },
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

describe('Which Paddle account a person pays through (LP-94)', () => {
  it('sends everyone to live, and nobody but the team to the sandbox', () => {
    // Only the sandbox is set up: the team can test, nobody else can pay at all.
    expect(billingEnvironment({ live: false, sandbox: true, tester: false })).toBeUndefined();
    expect(billingEnvironment({ live: false, sandbox: true, tester: true })).toBe('sandbox');
    // Both: real payments for everyone, the sandbox for the team unless they chose real ones.
    expect(billingEnvironment({ live: true, sandbox: true, tester: false })).toBe('live');
    expect(billingEnvironment({ live: true, sandbox: true, tester: false, prefersLive: true })).toBe('live');
    expect(billingEnvironment({ live: true, sandbox: true, tester: true })).toBe('sandbox');
    expect(billingEnvironment({ live: true, sandbox: true, tester: true, prefersLive: true })).toBe('live');
    // Choosing real payments while there are none keeps the team in the sandbox.
    expect(billingEnvironment({ live: false, sandbox: true, tester: true, prefersLive: true })).toBe('sandbox');
    expect(billingEnvironment({ live: true, sandbox: false, tester: true })).toBe('live');
    expect(billingEnvironment({ live: false, sandbox: false, tester: true })).toBeUndefined();
  });

  it('reads both accounts from the environment, and the first names into whichever has none of its own', () => {
    const set = (prefix: string) => ({ [`${prefix}API_KEY`]: `${prefix}key`, [`${prefix}WEBHOOK_SECRET`]: 's', [`${prefix}CLIENT_TOKEN`]: 't', [`${prefix}PRICE_PLUS_USD`]: 'pri_1', [`${prefix}PRICE_PLUS_YEAR_USD`]: 'pri_2' });
    expect(paddleConfigs({})).toEqual({});
    // What is on the server today: the first names with PADDLE_SANDBOX=true are the sandbox.
    const today = paddleConfigs({ ...set('PADDLE_'), PADDLE_SANDBOX: 'true' });
    expect(today.paddle).toBeUndefined();
    expect(today.paddleSandbox).toMatchObject({ apiKey: 'PADDLE_key', sandbox: true, prices: { usd: 'pri_1' }, yearPrices: { usd: 'pri_2' } });
    // Live added beside it, under its own names.
    const both = paddleConfigs({ ...set('PADDLE_'), PADDLE_SANDBOX: 'true', ...set('PADDLE_LIVE_') });
    expect(both.paddle).toMatchObject({ apiKey: 'PADDLE_LIVE_key', sandbox: false });
    expect(both.paddleSandbox).toMatchObject({ apiKey: 'PADDLE_key', sandbox: true });
    // The first names without the flag are live, as before.
    expect(paddleConfigs(set('PADDLE_'))).toMatchObject({ paddle: { apiKey: 'PADDLE_key', sandbox: false } });
    expect(paddleConfigs({ ...set('PADDLE_SANDBOX_'), ...set('PADDLE_LIVE_') })).toMatchObject({ paddle: { sandbox: false }, paddleSandbox: { apiKey: 'PADDLE_SANDBOX_key', sandbox: true } });
    // Half a set still refuses to boot.
    expect(() => paddleConfigs({ PADDLE_LIVE_API_KEY: 'k' })).toThrow('PADDLE_LIVE_API_KEY needs PADDLE_LIVE_WEBHOOK_SECRET.');
  });
});

describe('What a purchase proves, and how long Plus lasts (LP-98)', () => {
  const key = 'k'.repeat(32);
  const ana = '64f0c1e2a3b4c5d6e7f80912';
  const other = '64f0c1e2a3b4c5d6e7f80913';

  it('believes the account in a purchase only with the server\u2019s tag for that account', () => {
    expect(taggedAccount({ userId: ana, sig: accountTag(key, ana) }, key)).toBe(ana);
    // No tag, a tag made for another account, a tag under another key, or nonsense.
    expect(taggedAccount({ userId: ana }, key)).toBeUndefined();
    expect(taggedAccount({ userId: other, sig: accountTag(key, ana) }, key)).toBeUndefined();
    expect(taggedAccount({ userId: ana, sig: accountTag('x'.repeat(32), ana) }, key)).toBeUndefined();
    expect(taggedAccount({ userId: 'not-an-id', sig: accountTag(key, 'not-an-id') }, key)).toBeUndefined();
    expect(taggedAccount(null, key)).toBeUndefined();
  });

  it('gives a paid-up subscription its period, and a past-due one three days', () => {
    const period = { starts_at: '2026-12-08T09:00:00Z', ends_at: '2027-01-08T09:00:00Z' };
    const base = { id: 'sub_1', customer_id: 'ctm_1' };
    const now = '2026-12-20T00:00:00Z';
    expect(plusUntil({ ...base, status: 'active', current_billing_period: period } as PaddleSubscription, now)).toBe('2027-01-08');
    expect(plusUntil({ ...base, status: 'trialing', current_billing_period: period } as PaddleSubscription, now)).toBe('2027-01-08');
    expect(plusUntil({ ...base, status: 'past_due', current_billing_period: period } as PaddleSubscription, now)).toBe('2026-12-11');
    // Never past the period's own end, and from now when Paddle names no period.
    expect(plusUntil({ ...base, status: 'past_due', current_billing_period: { starts_at: '2026-12-08T09:00:00Z', ends_at: '2026-12-09T09:00:00Z' } } as PaddleSubscription, now)).toBe('2026-12-09');
    expect(plusUntil({ ...base, status: 'past_due', current_billing_period: null } as PaddleSubscription, now)).toBe('2026-12-23');
    expect(plusUntil({ ...base, status: 'canceled', current_billing_period: null, canceled_at: '2026-12-05T10:00:00Z' } as PaddleSubscription, now)).toBe('2026-12-05');
  });
});

describe('top-up orders (spec 058)', () => {
  const order = { userId: '6b0000000000000000000001', packId: 'credits-150', credits: 150, currency: 'usd' as const, cents: 499 };
  const data = (extra: Record<string, unknown> = {}) => ({ kind: 'credits', ...order, sig: creditTag('k', order), ...extra });
  it('believes only an order the server signed, exactly as signed', () => {
    expect(taggedCreditOrder(data(), 'k')).toEqual(order);
    expect(taggedCreditOrder(data(), 'other')).toBeUndefined();
    expect(taggedCreditOrder(data({ credits: 1500 }), 'k')).toBeUndefined();
    expect(taggedCreditOrder(data({ cents: 1 }), 'k')).toBeUndefined();
    expect(taggedCreditOrder(data({ kind: 'plus' }), 'k')).toBeUndefined();
    expect(taggedCreditOrder({ kind: 'credits', ...order }, 'k')).toBeUndefined();
  });
});
