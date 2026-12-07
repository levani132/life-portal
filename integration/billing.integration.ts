/**
 * LP-69: Plus on the web through Stripe, with Stripe itself stubbed at the gateway. Plus is
 * turned on and off only by the signed webhook (re-reading the subscription from Stripe), a
 * second checkout while paying is refused, and deleting the account cancels the subscription.
 */
import type { BillingStatus, MyPlan } from '@life-portal/shared-types';
import type Stripe from 'stripe';
import { CONFIG } from '../apps/api/src/config/configuration';
import { StripeGateway } from '../apps/api/src/billing/billing';
import { AiCoreService } from '../apps/api/src/ai/ai-core';
import { RevenueCatGateway, type RevenueCatSubscriber } from '../apps/api/src/billing/revenuecat';
import { startApi, type TestApi } from './harness';

let api: TestApi;
const calls: { checkout: Stripe.Checkout.SessionCreateParams[]; customers: string[]; cancelled: string[] } = { checkout: [], customers: [], cancelled: [] };
let subscription: Partial<Stripe.Subscription>;

beforeAll(async () => {
  api = await startApi();
  Object.assign(api.app.get(CONFIG), {
    stripe: { secretKey: 'sk_test_x', webhookSecret: 'whsec_x', prices: { usd: 'price_usd', eur: 'price_eur' }, automaticTax: true },
    webBaseUrl: 'https://lifeportal.test',
  });
  const gateway = api.app.get(StripeGateway);
  gateway.createCustomer = async (userId) => {
    calls.customers.push(userId);
    return `cus_${userId}`;
  };
  gateway.checkout = async (params) => {
    calls.checkout.push(params);
    return 'https://checkout.stripe.test/session';
  };
  gateway.portal = async (customer) => `https://billing.stripe.test/${customer}`;
  gateway.subscription = async () => subscription as Stripe.Subscription;
  gateway.cancel = async (id) => {
    calls.cancelled.push(id);
  };
  // A "signature" is good when it says so; the event is the body.
  gateway.event = (raw, signature) => {
    if (signature !== 'good') throw new Error('bad signature');
    return JSON.parse(raw.toString()) as Stripe.Event;
  };
});
afterAll(() => api?.close());

const hook = (signature: string, event: unknown) => fetch(`${api.url}/billing/stripe-webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': signature }, body: JSON.stringify(event) });

describe('Plus on the web', () => {
  it('checks out once, turns Plus on from the webhook only, and back off when it ends', async () => {
    const ana = await api.account('ana');
    const status = (await api.call<BillingStatus>(ana, 'GET', '/billing')).body;
    expect(status).toEqual({ available: true, creditPacks: expect.any(Array), provider: 'stripe', prices: { usd: 1199, eur: 1199 }, yearPrices: {} });

    expect((await api.call(ana, 'POST', '/billing/checkout', { currency: 'gbp' })).status).toBe(400);
    const checkout = await api.call<{ url: string }>(ana, 'POST', '/billing/checkout', { currency: 'eur' });
    expect(checkout.body.url).toBe('https://checkout.stripe.test/session');
    await api.call(ana, 'POST', '/billing/checkout', { currency: 'usd' });
    expect(calls.customers).toEqual([ana.id]);
    expect(calls.checkout[0]).toMatchObject({
      mode: 'subscription',
      customer: `cus_${ana.id}`,
      client_reference_id: ana.id,
      line_items: [{ price: 'price_eur', quantity: 1 }],
      subscription_data: { metadata: { userId: ana.id } },
      automatic_tax: { enabled: true },
      success_url: 'https://lifeportal.test/settings/ai-usage?checkout=done',
    });
    // Returning from Checkout changes nothing by itself.
    expect((await api.call<MyPlan>(ana, 'GET', '/ai/plan')).body.tier).toBe('free');

    const periodEnd = Math.floor(Date.UTC(2027, 0, 15) / 1000);
    subscription = { id: 'sub_1', customer: `cus_${ana.id}`, status: 'active', currency: 'eur', cancel_at_period_end: false, metadata: { userId: ana.id }, items: { data: [{ current_period_end: periodEnd }] } as unknown as Stripe.ApiList<Stripe.SubscriptionItem> };
    expect((await hook('forged', { type: 'customer.subscription.created', data: { object: { id: 'sub_1', object: 'subscription' } } })).status).toBe(400);
    expect((await api.call<MyPlan>(ana, 'GET', '/ai/plan')).body.tier).toBe('free');
    expect((await hook('good', { type: 'checkout.session.completed', data: { object: { object: 'checkout.session', subscription: 'sub_1' } } })).status).toBe(200);
    expect((await api.call<MyPlan>(ana, 'GET', '/ai/plan?today=2026-12-20')).body).toMatchObject({ tier: 'plus', source: 'stripe', until: '2027-01-15' });
    expect((await api.call<BillingStatus>(ana, 'GET', '/billing')).body.subscription).toEqual({ status: 'active', until: '2027-01-15', endsAtPeriodEnd: false, currency: 'eur' });
    expect((await api.call<{ code: string }>(ana, 'POST', '/billing/checkout', { currency: 'eur' })).body.code).toBe('ALREADY_SUBSCRIBED');
    expect((await api.call<{ url: string }>(ana, 'POST', '/billing/portal')).body.url).toBe(`https://billing.stripe.test/cus_${ana.id}`);

    // Cancelled at period end: still Plus until then. Ended: Free.
    subscription = { ...subscription, cancel_at_period_end: true };
    await hook('good', { type: 'customer.subscription.updated', data: { object: { id: 'sub_1', object: 'subscription' } } });
    expect((await api.call<BillingStatus>(ana, 'GET', '/billing')).body.subscription?.endsAtPeriodEnd).toBe(true);
    subscription = { ...subscription, status: 'canceled' };
    await hook('good', { type: 'customer.subscription.deleted', data: { object: { id: 'sub_1', object: 'subscription' } } });
    expect((await api.call<MyPlan>(ana, 'GET', '/ai/plan?today=2026-12-20')).body.tier).toBe('free');
  });

  it('cancels a paid subscription before the account is deleted', async () => {
    const bo = await api.account('bo');
    await api.call(bo, 'POST', '/billing/checkout', { currency: 'usd' });
    subscription = { id: 'sub_bo', customer: `cus_${bo.id}`, status: 'active', currency: 'usd', cancel_at_period_end: false, metadata: { userId: bo.id }, items: { data: [{ current_period_end: Math.floor(Date.UTC(2027, 0, 1) / 1000) }] } as unknown as Stripe.ApiList<Stripe.SubscriptionItem> };
    await hook('good', { type: 'customer.subscription.created', data: { object: { id: 'sub_bo', object: 'subscription' } } });
    await api.db.collection('users').updateOne({ email: bo.email }, { $unset: { passwordHash: 1 } });
    expect((await api.call(bo, 'POST', '/account/delete', { confirmEmail: bo.email })).status).toBe(200);
    expect(calls.cancelled).toEqual(['sub_bo']);
    expect(await api.db.collection('billing_customers').countDocuments({ userId: bo.id })).toBe(0);
  });

  it('takes the native apps’ purchases only from RevenueCat’s own read, and one store ending never ends another’s Plus', async () => {
    const cy = await api.account('cy');
    Object.assign(api.app.get(CONFIG), { revenueCat: { secretKey: 'sk_rc', webhookAuth: 'Bearer rc-secret', entitlement: 'plus', appleKey: 'appl_public' } });
    // What RevenueCat would answer for each account; the webhook's body says nothing about it.
    const subscribers = new Map<string, RevenueCatSubscriber>();
    const forgotten: string[] = [];
    const gateway = api.app.get(RevenueCatGateway);
    gateway.subscriber = async (id) => subscribers.get(id) ?? {};
    gateway.forget = async (id) => void forgotten.push(id);
    const rc = (auth: string, event: Record<string, unknown>) =>
      fetch(`${api.url}/billing/revenuecat-webhook`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: auth }, body: JSON.stringify({ api_version: '1.0', event }) });
    const bought = (subscription: Record<string, unknown> = {}, expires = '2027-02-01T10:00:00Z'): RevenueCatSubscriber => ({
      entitlements: { plus: { expires_date: expires, product_identifier: 'plus_monthly', purchase_date: '2026-12-01T10:00:00Z' } },
      subscriptions: { plus_monthly: { expires_date: expires, purchase_date: '2026-12-01T10:00:00Z', period_type: 'normal', store: 'app_store', is_sandbox: false, ...subscription } },
    });
    const plan = async (today = '2026-12-20') => (await api.call<MyPlan>(cy, 'GET', `/ai/plan?today=${today}`)).body;

    expect((await rc('Bearer wrong', { type: 'INITIAL_PURCHASE', app_user_id: cy.id })).status).toBe(401);
    // A webhook claiming a purchase that RevenueCat does not know gives nothing.
    expect((await rc('Bearer rc-secret', { type: 'INITIAL_PURCHASE', app_user_id: cy.id, entitlement_ids: ['plus'], store: 'APP_STORE' })).status).toBe(200);
    expect((await plan()).tier).toBe('free');

    // The app's sync after buying turns Plus on at once, and GET /billing shows it with the keys.
    subscribers.set(cy.id, bought());
    const synced = await api.call<BillingStatus>(cy, 'POST', '/billing/store/sync');
    expect(synced.status).toBe(200);
    expect(synced.body).toMatchObject({ store: { apple: 'appl_public' }, storeSubscription: { store: 'apple', status: 'active', until: '2027-02-01', endsAtPeriodEnd: false, interval: 'month' } });
    expect(await plan()).toMatchObject({ tier: 'plus', source: 'apple', until: '2027-02-01' });

    // A Stripe subscription ending (say, an old web one) leaves the App Store's Plus alone.
    subscription = { id: 'sub_cy', customer: `cus_${cy.id}`, status: 'canceled', currency: 'usd', cancel_at_period_end: false, metadata: { userId: cy.id }, items: { data: [{ current_period_end: Math.floor(Date.UTC(2026, 11, 1) / 1000) }] } as unknown as Stripe.ApiList<Stripe.SubscriptionItem> };
    await hook('good', { type: 'customer.subscription.deleted', data: { object: { id: 'sub_cy', object: 'subscription' } } });
    expect(await plan()).toMatchObject({ tier: 'plus', source: 'apple' });

    // Cancelled in the store: Plus to the end of the period; expired: Free.
    subscribers.set(cy.id, bought({ unsubscribe_detected_at: '2026-12-15T10:00:00Z' }));
    await rc('Bearer rc-secret', { type: 'CANCELLATION', app_user_id: cy.id });
    expect((await api.call<BillingStatus>(cy, 'GET', '/billing')).body.storeSubscription).toMatchObject({ endsAtPeriodEnd: true });
    expect((await plan('2027-01-31')).tier).toBe('plus');
    subscribers.set(cy.id, bought({}, '2026-12-19T10:00:00Z'));
    await rc('Bearer rc-secret', { type: 'EXPIRATION', app_user_id: cy.id });
    expect((await plan()).tier).toBe('free');

    // Restored under another account: the transfer reads both, so Plus moves with the purchase.
    const dee = await api.account('dee');
    subscribers.set(cy.id, bought());
    await api.call(cy, 'POST', '/billing/store/sync');
    subscribers.set(dee.id, bought());
    subscribers.delete(cy.id);
    await rc('Bearer rc-secret', { type: 'TRANSFER', transferred_from: [cy.id], transferred_to: [dee.id] });
    expect((await plan()).tier).toBe('free');
    expect((await api.call<MyPlan>(dee, 'GET', '/ai/plan?today=2026-12-20')).body).toMatchObject({ tier: 'plus', source: 'apple' });
    expect(await api.db.collection('store_subscriptions').countDocuments({ userId: cy.id })).toBe(0);

    // Deleting the account asks RevenueCat to forget it (no password: confirmed by email, as above).
    await api.db.collection('users').updateOne({ email: dee.email }, { $unset: { passwordHash: 1 } });
    expect((await api.call(dee, 'POST', '/account/delete', { confirmEmail: dee.email })).status).toBe(200);
    expect(forgotten).toContain(dee.id);
  });

  it('keeps Plus from a web subscription that still pays when a store subscription ends, and puts an affected account right (LP-246)', async () => {
    const eve = await api.account('eve');
    Object.assign(api.app.get(CONFIG), { revenueCat: { secretKey: 'sk_rc', webhookAuth: 'Bearer rc-secret', entitlement: 'plus', appleKey: 'appl_public' } });
    const subscribers = new Map<string, RevenueCatSubscriber>();
    api.app.get(RevenueCatGateway).subscriber = async (id) => subscribers.get(id) ?? {};
    const today = new Date().toISOString().slice(0, 10);
    const plan = async () => (await api.call<MyPlan>(eve, 'GET', `/ai/plan?today=${today}`)).body;
    // Paid on the web to the end of the year, cancelled (it will not renew).
    await api.db.collection('billing_customers').insertOne({ userId: eve.id, customerId: `ctm_${eve.id}`, provider: 'paddle', subscriptionId: 'sub_eve', status: 'active', endsAtPeriodEnd: true, until: '2099-01-01' });
    await api.db.collection('entitlements').updateOne({ userId: eve.id }, { $set: { userId: eve.id, plus: { source: 'paddle', active: true, until: '2099-01-01' } } }, { upsert: true });

    // A store purchase takes Plus over; when it expires, the web subscription's Plus stays.
    const store = (expires: string): RevenueCatSubscriber => ({
      entitlements: { plus: { expires_date: expires, product_identifier: 'plus_monthly', purchase_date: '2026-12-01T10:00:00Z' } },
      subscriptions: { plus_monthly: { expires_date: expires, purchase_date: '2026-12-01T10:00:00Z', period_type: 'normal', store: 'app_store', is_sandbox: true } },
    });
    subscribers.set(eve.id, store('2099-02-01T10:00:00Z'));
    await api.call(eve, 'POST', '/billing/store/sync');
    expect(await plan()).toMatchObject({ tier: 'plus', source: 'apple' });
    subscribers.set(eve.id, store('2020-01-01T10:00:00Z'));
    await api.call(eve, 'POST', '/billing/store/sync');
    expect(await plan()).toMatchObject({ tier: 'plus', source: 'paddle', until: '2099-01-01' });

    // An account caught by it before per-source Plus (LP-247): one Plus, off, the web still paying.
    // Reading billing puts it right.
    await api.db.collection('entitlements').updateOne({ userId: eve.id }, { $set: { plus: { source: 'apple', active: false, until: '2020-01-01' } }, $unset: { plusSources: '' } });
    expect((await plan()).tier).toBe('free');
    expect((await api.call(eve, 'GET', '/billing')).status).toBe(200);
    expect(await plan()).toMatchObject({ tier: 'plus', source: 'paddle' });

    // The other way round (LP-247): paid in the app, then on the web; the web one is refunded and
    // ends, and the app's, still renewing, keeps Plus.
    const fay = await api.account('fay');
    const fayPlan = async () => (await api.call<MyPlan>(fay, 'GET', `/ai/plan?today=${today}`)).body;
    subscribers.set(fay.id, store('2099-03-01T10:00:00Z'));
    await api.call(fay, 'POST', '/billing/store/sync');
    expect(await fayPlan()).toMatchObject({ tier: 'plus', source: 'apple' });
    const ai = api.app.get(AiCoreService);
    await ai.setPaidPlus(fay.id, 'paddle', true, '2099-01-01');
    await ai.setPaidPlus(fay.id, 'paddle', false, '2026-12-01');
    expect(await fayPlan()).toMatchObject({ tier: 'plus', source: 'apple', until: '2099-03-01' });
    await ai.setPaidPlus(fay.id, 'apple', false, '2026-12-01');
    expect((await fayPlan()).tier).toBe('free');
    // A gift from the developer outlives any payment that starts and ends after it.
    const developer = await api.account('developer');
    const config = api.app.get<{ developerUserId?: string }>(CONFIG);
    config.developerUserId = developer.id;
    try {
      await ai.comp(developer.id, fay.id, { plus: true });
      await ai.setPaidPlus(fay.id, 'paddle', true, '2099-01-01');
      await ai.setPaidPlus(fay.id, 'paddle', false, '2026-12-01');
      expect(await fayPlan()).toMatchObject({ tier: 'plus', source: 'comp' });
      await ai.comp(developer.id, fay.id, { plus: false });
      expect((await fayPlan()).tier).toBe('free');
    } finally {
      config.developerUserId = undefined;
    }

    // Nothing paying anywhere: Free stays Free.
    await api.db.collection('billing_customers').updateOne({ userId: eve.id }, { $set: { status: 'canceled', until: '2020-01-01' } });
    await api.db.collection('entitlements').updateOne({ userId: eve.id }, { $set: { plus: { source: 'paddle', active: false, until: '2020-01-01' } }, $unset: { plusSources: '' } });
    await api.call(eve, 'GET', '/billing');
    expect((await plan()).tier).toBe('free');
  });
});

