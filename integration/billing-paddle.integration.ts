/**
 * Plus through Paddle (owner, 2026-12-01): Paddle is the merchant of record. The checkout is a
 * transaction made by the server with the account id in it; Plus is turned on and off only by
 * Paddle's signed webhook, which re-reads the subscription. Paddle's API is stubbed; signatures
 * are real.
 */
import { createHmac } from 'node:crypto';
import type { BillingStatus, MyPlan } from '@life-portal/shared-types';
import { CONFIG } from '../apps/api/src/config/configuration';
import { PaddleGateway, type PaddleSubscription } from '../apps/api/src/billing/paddle';
import { startApi, type TestApi } from './harness';

let api: TestApi;
const secret = 'pdl_ntfset_secret';
const calls: { transactions: { price: string; userId: string; customer?: string; trialDays?: number }[]; cancelled: string[] } = { transactions: [], cancelled: [] };
let subscription: PaddleSubscription;

beforeAll(async () => {
  api = await startApi();
  Object.assign(api.app.get(CONFIG), {
    paddle: { apiKey: 'pdl_sdbx_apikey', webhookSecret: secret, clientToken: 'test_client_token', prices: { usd: 'pri_usd', eur: 'pri_eur' }, yearPrices: { usd: 'pri_year_usd' }, sandbox: true },
  });
  const gateway = api.app.get(PaddleGateway);
  gateway.createTransaction = async (price, userId, customer, trialDays) => {
    calls.transactions.push({ price, userId, ...(customer ? { customer } : {}), ...(trialDays ? { trialDays } : {}) });
    return 'txn_01';
  };
  // What Paddle charges is what the app shows; where Paddle cannot be asked, AI settings' figure.
  gateway.priceCents = async (id) => ({ pri_usd: 1250, pri_year_usd: 8000 })[id];
  gateway.subscription = async () => subscription;
  gateway.portal = async (customer) => `https://sandbox-customer-portal.paddle.com/${customer}`;
  gateway.cancelNow = async (id) => void calls.cancelled.push(id);
  gateway.keep = async () => (subscription = { ...subscription, scheduled_change: null });
});
afterAll(() => api?.close());

const hook = (event: unknown, signWith = secret) => {
  const raw = JSON.stringify(event);
  const ts = Math.floor(Date.now() / 1000);
  const h1 = createHmac('sha256', signWith).update(`${ts}:${raw}`).digest('hex');
  return fetch(`${api.url}/billing/paddle-webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'paddle-signature': `ts=${ts};h1=${h1}` }, body: raw });
};

describe('Plus through Paddle', () => {
  it('makes a transaction for the account, turns Plus on from the webhook only, and keeps it to the end of a cancelled period', async () => {
    const ana = await api.account('ana');
    expect((await api.call<BillingStatus>(ana, 'GET', '/billing')).body).toEqual({
      available: true,
      provider: 'paddle',
      paddle: { clientToken: 'test_client_token', sandbox: true },
      // Dollars as Paddle has them; euros from AI settings, because Paddle did not answer for them.
      prices: { usd: 1250, eur: 1199 },
      // Yearly only where a yearly price is configured.
      yearPrices: { usd: 8000 },
    });
    expect((await api.call<{ transactionId: string }>(ana, 'POST', '/billing/checkout', { currency: 'eur' })).body).toEqual({ transactionId: 'txn_01' });
    expect(calls.transactions).toEqual([{ price: 'pri_eur', userId: ana.id }]);
    expect((await api.call<MyPlan>(ana, 'GET', '/ai/plan')).body.tier).toBe('free');

    subscription = {
      id: 'sub_01', status: 'active', customer_id: 'ctm_01', currency_code: 'EUR', custom_data: { userId: ana.id },
      current_billing_period: { starts_at: '2026-12-01T10:00:00Z', ends_at: '2027-01-01T10:00:00Z' }, scheduled_change: null,
    };
    // A forged signature changes nothing.
    expect((await hook({ event_type: 'subscription.created', data: { id: 'sub_01' } }, 'wrong')).status).toBe(400);
    expect((await api.call<MyPlan>(ana, 'GET', '/ai/plan')).body.tier).toBe('free');
    expect((await hook({ event_type: 'transaction.completed', data: { id: 'txn_01', subscription_id: 'sub_01' } })).status).toBe(200);
    expect((await api.call<MyPlan>(ana, 'GET', '/ai/plan?today=2026-12-15')).body).toMatchObject({ tier: 'plus', source: 'paddle', until: '2027-01-01' });
    expect((await api.call<BillingStatus>(ana, 'GET', '/billing')).body.subscription).toEqual({ status: 'active', until: '2027-01-01', endsAtPeriodEnd: false, currency: 'eur' });
    expect((await api.call<{ code: string }>(ana, 'POST', '/billing/checkout', { currency: 'eur' })).body.code).toBe('ALREADY_SUBSCRIBED');
    expect((await api.call<{ url: string }>(ana, 'POST', '/billing/portal')).body.url).toBe('https://sandbox-customer-portal.paddle.com/ctm_01');

    // Cancelled in Paddle's portal: Plus to the end of the period; then canceled: Free.
    subscription = { ...subscription, scheduled_change: { action: 'cancel', effective_at: '2027-01-01T10:00:00Z' } };
    await hook({ event_type: 'subscription.updated', data: { id: 'sub_01' } });
    expect((await api.call<BillingStatus>(ana, 'GET', '/billing')).body.subscription?.endsAtPeriodEnd).toBe(true);
    subscription = { ...subscription, status: 'canceled', current_billing_period: null, canceled_at: '2027-01-01T10:00:00Z', scheduled_change: null };
    await hook({ event_type: 'subscription.canceled', data: { id: 'sub_01' } });
    expect((await api.call<MyPlan>(ana, 'GET', '/ai/plan?today=2026-12-15')).body.tier).toBe('free');

    // Buying again uses the same Paddle customer.
    await api.call(ana, 'POST', '/billing/checkout', { currency: 'usd' });
    expect(calls.transactions.at(-1)).toEqual({ price: 'pri_usd', userId: ana.id, customer: 'ctm_01' });
  });

  it('starts the free week only through the checkout with a card, once, and lets a person pay at once instead', async () => {
    const cy = await api.account('cy');
    // With payments set up the free week is no longer given without a card.
    expect((await api.call<{ code: string }>(cy, 'POST', '/ai/plan/trial?today=2026-12-01')).body.code).toBe('TRIAL_NEEDS_CARD');
    expect((await api.call<MyPlan>(cy, 'GET', '/ai/plan?today=2026-12-01')).body).toMatchObject({ tier: 'free', trialAvailable: true });

    // Paying at once stays possible while the free week is unused.
    await api.call(cy, 'POST', '/billing/checkout', { currency: 'usd' });
    expect(calls.transactions.at(-1)).toEqual({ price: 'pri_usd', userId: cy.id });
    // The free week: the same price with the trial's length from AI settings.
    expect((await api.call<{ transactionId: string }>(cy, 'POST', '/billing/checkout', { currency: 'usd', trial: true })).body).toEqual({ transactionId: 'txn_01' });
    expect(calls.transactions.at(-1)).toEqual({ price: 'pri_usd', userId: cy.id, trialDays: 7 });

    // Paddle says the trial began: Plus is on until the week ends, and the one free week is used.
    subscription = {
      id: 'sub_cy', status: 'trialing', customer_id: 'ctm_cy', currency_code: 'USD', custom_data: { userId: cy.id }, started_at: '2026-12-01T09:00:00Z',
      current_billing_period: { starts_at: '2026-12-01T09:00:00Z', ends_at: '2026-12-08T09:00:00Z' }, scheduled_change: null,
    };
    await hook({ event_type: 'subscription.created', data: { id: 'sub_cy' } });
    expect((await api.call<MyPlan>(cy, 'GET', '/ai/plan?today=2026-12-03')).body).toMatchObject({ tier: 'plus', source: 'paddle', until: '2026-12-08', trialAvailable: false });
    expect((await api.call<BillingStatus>(cy, 'GET', '/billing')).body.subscription).toEqual({ status: 'trialing', until: '2026-12-08', endsAtPeriodEnd: false, currency: 'usd' });

    // Cancelled during the week: back on Free, and no second free week; paying is still open.
    subscription = { ...subscription, status: 'canceled', current_billing_period: null, canceled_at: '2026-12-03T10:00:00Z' };
    await hook({ event_type: 'subscription.canceled', data: { id: 'sub_cy' } });
    expect((await api.call<MyPlan>(cy, 'GET', '/ai/plan?today=2026-12-04')).body).toMatchObject({ tier: 'free', trialAvailable: false });
    expect((await api.call<{ code: string }>(cy, 'POST', '/billing/checkout', { currency: 'usd', trial: true })).body.code).toBe('TRIAL_USED');
    await api.call(cy, 'POST', '/billing/checkout', { currency: 'usd' });
    expect(calls.transactions.at(-1)).toEqual({ price: 'pri_usd', userId: cy.id, customer: 'ctm_cy' });
  });

  it('sells the yearly plan where a yearly price exists, and records how the subscription is billed', async () => {
    const di = await api.account('di');
    await api.call(di, 'POST', '/billing/checkout', { currency: 'usd', interval: 'year' });
    expect(calls.transactions.at(-1)).toEqual({ price: 'pri_year_usd', userId: di.id });
    // No yearly price in euros: refused, not sold monthly instead.
    expect((await api.call<{ code: string }>(di, 'POST', '/billing/checkout', { currency: 'eur', interval: 'year' })).body.code).toBe('BILLING_OFF');
    expect((await api.call(di, 'POST', '/billing/checkout', { currency: 'usd', interval: 'week' })).status).toBe(400);

    subscription = {
      id: 'sub_di', status: 'active', customer_id: 'ctm_di', currency_code: 'USD', custom_data: { userId: di.id }, billing_cycle: { interval: 'year', frequency: 1 },
      current_billing_period: { starts_at: '2026-12-01T09:00:00Z', ends_at: '2027-12-01T09:00:00Z' }, scheduled_change: null,
    };
    await hook({ event_type: 'subscription.created', data: { id: 'sub_di' } });
    expect((await api.call<BillingStatus>(di, 'GET', '/billing')).body.subscription).toEqual({ status: 'active', until: '2027-12-01', endsAtPeriodEnd: false, currency: 'usd', interval: 'year' });
    expect((await api.call<MyPlan>(di, 'GET', '/ai/plan?today=2027-06-01')).body).toMatchObject({ tier: 'plus', until: '2027-12-01' });
  });

  it('lets a person keep a subscription they cancelled, until it has ended', async () => {
    const eli = await api.account('eli');
    expect((await api.call(eli, 'POST', '/billing/keep')).status).toBe(404);
    subscription = {
      id: 'sub_eli', status: 'active', customer_id: 'ctm_eli', currency_code: 'USD', custom_data: { userId: eli.id }, billing_cycle: { interval: 'month', frequency: 1 },
      current_billing_period: { starts_at: '2026-12-01T09:00:00Z', ends_at: '2027-01-01T09:00:00Z' }, scheduled_change: null,
    };
    await hook({ event_type: 'subscription.created', data: { id: 'sub_eli' } });
    // Nothing to take back while it renews.
    expect((await api.call<{ code: string }>(eli, 'POST', '/billing/keep')).body.code).toBe('NOT_ENDING');
    subscription = { ...subscription, scheduled_change: { action: 'cancel', effective_at: '2027-01-01T09:00:00Z' } };
    await hook({ event_type: 'subscription.updated', data: { id: 'sub_eli' } });
    expect((await api.call<BillingStatus>(eli, 'GET', '/billing')).body.subscription?.endsAtPeriodEnd).toBe(true);
    const kept = await api.call<BillingStatus>(eli, 'POST', '/billing/keep');
    expect(kept.body.subscription).toEqual({ status: 'active', until: '2027-01-01', endsAtPeriodEnd: false, currency: 'usd', interval: 'month' });
    expect((await api.call<MyPlan>(eli, 'GET', '/ai/plan?today=2026-12-20')).body.tier).toBe('plus');
  });

  it('ignores a subscription for no known account, and cancels a live one before the account is deleted', async () => {
    subscription = { id: 'sub_x', status: 'active', customer_id: 'ctm_x', custom_data: { userId: '6b0000000000000000000000' }, current_billing_period: { starts_at: '2026-12-01T00:00:00Z', ends_at: '2027-01-01T00:00:00Z' } };
    expect((await hook({ event_type: 'subscription.created', data: { id: 'sub_x' } })).status).toBe(200);
    expect(await api.db.collection('billing_customers').countDocuments({ customerId: 'ctm_x' })).toBe(0);

    const bo = await api.account('bo');
    subscription = { id: 'sub_bo', status: 'active', customer_id: 'ctm_bo', custom_data: { userId: bo.id }, current_billing_period: { starts_at: '2026-12-01T00:00:00Z', ends_at: '2027-01-01T00:00:00Z' } };
    await hook({ event_type: 'subscription.activated', data: { id: 'sub_bo' } });
    await api.db.collection('users').updateOne({ email: bo.email }, { $unset: { passwordHash: 1 } });
    expect((await api.call(bo, 'POST', '/account/delete', { confirmEmail: bo.email })).status).toBe(200);
    expect(calls.cancelled).toEqual(['sub_bo']);
  });

  it('keeps the sandbox to the team: nobody else can pay there or get Plus from it (LP-94)', async () => {
    const sandboxSecret = 'pdl_ntfset_sandbox';
    Object.assign(api.app.get(CONFIG), {
      paddleSandbox: { apiKey: 'pdl_sdbx_other', webhookSecret: sandboxSecret, clientToken: 'test_sandbox_token', prices: { usd: 'pri_sbx_usd' }, sandbox: true },
    });
    const fay = await api.account('fay');
    const gio = await api.account('gio');
    await api.db.collection('users').updateOne({ email: gio.email }, { $set: { cohort: 'team' } });

    // Someone outside the team pays through the first account, and is not told about the other.
    const outside = (await api.call<BillingStatus>(fay, 'GET', '/billing')).body;
    expect(outside.paddle?.clientToken).toBe('test_client_token');
    expect(outside.tester).toBeUndefined();
    await api.call(fay, 'POST', '/billing/checkout', { currency: 'usd' });
    expect(calls.transactions.at(-1)).toEqual({ price: 'pri_usd', userId: fay.id });
    expect((await api.call(fay, 'POST', '/billing/environment', { live: false })).status).toBe(403);

    // A sandbox subscription naming them, properly signed by the sandbox, gives them nothing.
    subscription = {
      id: 'sub_fake', status: 'active', customer_id: 'ctm_fake', currency_code: 'USD', custom_data: { userId: fay.id },
      current_billing_period: { starts_at: '2026-12-01T09:00:00Z', ends_at: '2027-01-01T09:00:00Z' }, scheduled_change: null,
    };
    expect((await hook({ event_type: 'subscription.created', data: { id: 'sub_fake' } }, sandboxSecret)).status).toBe(200);
    expect((await api.call<MyPlan>(fay, 'GET', '/ai/plan?today=2026-12-15')).body.tier).toBe('free');
    expect(await api.db.collection('billing_customers').countDocuments({ customerId: 'ctm_fake' })).toBe(0);

    // A team member tests in the sandbox, and it does give them Plus.
    const inside = (await api.call<BillingStatus>(gio, 'GET', '/billing')).body;
    expect(inside.paddle).toEqual({ clientToken: 'test_sandbox_token', sandbox: true });
    expect(inside.tester).toEqual({ environment: 'sandbox', canSwitch: true });
    await api.call(gio, 'POST', '/billing/checkout', { currency: 'usd' });
    expect(calls.transactions.at(-1)).toEqual({ price: 'pri_sbx_usd', userId: gio.id });
    subscription = { ...subscription, id: 'sub_gio', customer_id: 'ctm_gio', custom_data: { userId: gio.id } };
    await hook({ event_type: 'subscription.created', data: { id: 'sub_gio' } }, sandboxSecret);
    expect((await api.call<MyPlan>(gio, 'GET', '/ai/plan?today=2026-12-15')).body).toMatchObject({ tier: 'plus', source: 'paddle' });
    expect((await api.db.collection('billing_customers').findOne({ customerId: 'ctm_gio' }))?.['environment']).toBe('sandbox');

    // They may choose real payments for themselves, and go back.
    expect((await api.call<BillingStatus>(gio, 'POST', '/billing/environment', { live: true })).body.tester).toEqual({ environment: 'live', canSwitch: true });
    expect((await api.call<BillingStatus>(gio, 'GET', '/billing')).body.paddle?.clientToken).toBe('test_client_token');
    expect((await api.call<BillingStatus>(gio, 'POST', '/billing/environment', { live: false })).body.tester?.environment).toBe('sandbox');
    delete (api.app.get(CONFIG) as { paddleSandbox?: unknown }).paddleSandbox;
  });
});

