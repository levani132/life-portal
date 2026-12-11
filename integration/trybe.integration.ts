/**
 * LP-287 (spec 062): Trybe creator attribution. A sign-up keeps the visitor ID it was sent (only a
 * well-formed one, never in a response); Plus payments the server hears about from Paddle and
 * RevenueCat are queued for Trybe and sent by the schedule, without email; refunds follow; a
 * top-up and an account without a visitor ID send nothing; deleting the account removes the queue.
 * Paddle, RevenueCat and Trybe are stubbed; Paddle's signatures are real.
 */
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { CONFIG } from '../apps/api/src/config/configuration';
import { accountTag, PaddleGateway, type PaddleSubscription } from '../apps/api/src/billing/paddle';
import { RevenueCatGateway } from '../apps/api/src/billing/revenuecat';
import { TrybeGateway, TrybeService } from '../apps/api/src/billing/trybe';
import { startApi, type TestApi } from './harness';

let api: TestApi;
const secret = 'pdl_ntfset_trybe';
let subscription: PaddleSubscription;
const sent: { path: string; body: Record<string, unknown> }[] = [];
let answer = 200;
const vid = '3f1c2a9e-7b4d-4c1e-9a2b-5d6e7f8a9b0c';

beforeAll(async () => {
  api = await startApi();
  Object.assign(api.app.get(CONFIG), {
    paddle: { apiKey: 'pdl_live_apikey', webhookSecret: secret, clientToken: 'live_client_token', prices: { usd: 'pri_usd', eur: 'pri_eur' } },
    revenueCat: { secretKey: 'sk_rc', webhookAuth: 'Bearer rc-secret', entitlement: 'plus', appleKey: 'appl_public' },
    trybeOrdersApiKey: 'sk_test_trybe',
  });
  const paddle = api.app.get(PaddleGateway);
  paddle.subscription = async () => subscription;
  api.app.get(RevenueCatGateway).subscriber = async () => ({});
  api.app.get(TrybeGateway).post = async (path, body) => {
    sent.push({ path, body });
    return { status: answer };
  };
});
afterAll(() => api?.close());

const paddleHook = (event: unknown) => {
  const raw = JSON.stringify(event);
  const ts = Math.floor(Date.now() / 1000);
  const h1 = createHmac('sha256', secret).update(`${ts}:${raw}`).digest('hex');
  return fetch(`${api.url}/billing/paddle-webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'paddle-signature': `ts=${ts};h1=${h1}` }, body: raw });
};
const rcHook = (event: Record<string, unknown>) =>
  fetch(`${api.url}/billing/revenuecat-webhook`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer rc-secret' }, body: JSON.stringify({ event }) });

/** A new account signed up from a page that sent `trybeVid`, signed in. */
async function attributed(name: string, trybeVid?: unknown) {
  const email = `${name}-${randomUUID().slice(0, 8)}@int.test`;
  const password = `pw-${randomUUID()}`;
  const from = { 'X-Forwarded-For': `10.${randomBytes(3).join('.')}` };
  const made = await api.signUp({ email, password, name, ...(trybeVid === undefined ? {} : { trybeVid }) } as never, from);
  expect(made.status).toBeLessThan(300);
  const login = await api.call<{ accessToken: string; refreshToken: string }>(null, 'POST', '/auth/login', { email, password }, from);
  const id = JSON.parse(Buffer.from(login.body.accessToken.split('.')[1], 'base64url').toString()).sub as string;
  return { id, email, password, accessToken: login.body.accessToken, refreshToken: login.body.refreshToken };
}

const drain = () => api.app.get(TrybeService).drain(new Date(Date.now() + 1000));

describe('Trybe attribution', () => {
  it('keeps a well-formed visitor ID at sign-up, never shows it, and drops one that is not', async () => {
    const ana = await attributed('ana', vid);
    const row = await api.db.collection('users').findOne({ email: ana.email });
    expect(row?.['attribution']).toEqual({ trybeVid: vid, at: expect.any(Date) });
    const me = await api.call(ana, 'GET', '/auth/me');
    expect(JSON.stringify(me.body)).not.toContain(vid);

    const ben = await attributed('ben', '<img src=x onerror=alert(1)>');
    expect((await api.db.collection('users').findOne({ email: ben.email }))?.['attribution']).toBeUndefined();
  });

  it('reports a Paddle payment and its refund, once, without email; a top-up and an unattributed account send nothing', async () => {
    const cy = await attributed('cy', vid);
    subscription = {
      id: 'sub_cy', status: 'active', customer_id: 'ctm_cy', currency_code: 'EUR', custom_data: { userId: cy.id, sig: accountTag(api.app.get(CONFIG).jwtSecret, cy.id) },
      current_billing_period: { starts_at: '2026-12-10T10:00:00Z', ends_at: '2027-01-10T10:00:00Z' }, scheduled_change: null,
    };
    const paid = { id: 'txn_cy_1', status: 'completed', subscription_id: 'sub_cy', currency_code: 'EUR', billed_at: '2026-12-10T10:00:00Z', details: { totals: { total: '1199', grand_total: '1199' } } };
    expect((await paddleHook({ event_type: 'transaction.paid', data: { ...paid, status: 'paid' } })).status).toBe(200);
    expect((await paddleHook({ event_type: 'transaction.completed', data: paid })).status).toBe(200);
    expect(await api.db.collection('trybe_orders').countDocuments({ userId: cy.id })).toBe(1);

    sent.length = 0;
    expect(await drain()).toBe(1);
    expect(sent).toEqual([{ path: '/orders', body: { apiKey: 'sk_test_trybe', orderId: 'txn_cy_1', value: 11.99, currency: 'EUR', vid, orderTime: '2026-12-10T10:00:00.000Z' } }]);
    expect(JSON.stringify(sent)).not.toContain(cy.email);
    // The stored row holds no key.
    expect(JSON.stringify(await api.db.collection('trybe_orders').find({ userId: cy.id }).toArray())).not.toContain('sk_test_trybe');

    // A top-up on the same account: not Plus, never reported.
    await paddleHook({ event_type: 'transaction.completed', data: { id: 'txn_cy_credits', status: 'completed', subscription_id: null, currency_code: 'EUR', custom_data: { kind: 'credits' }, details: { totals: { total: '499' } } } });
    // A full refund of the payment.
    await paddleHook({ event_type: 'adjustment.created', data: { id: 'adj_cy_1', action: 'refund', status: 'approved', transaction_id: 'txn_cy_1', subscription_id: 'sub_cy', currency_code: 'EUR', totals: { total: '1199' } } });
    sent.length = 0;
    await drain();
    expect(sent).toEqual([{ path: '/orders/refunds', body: { apiKey: 'sk_test_trybe', orderId: 'txn_cy_1', refundId: 'adj_cy_1', amount: 11.99, currency: 'EUR' } }]);

    // Someone who came without a visitor ID.
    const dee = await attributed('dee');
    subscription = { ...subscription, id: 'sub_dee', customer_id: 'ctm_dee', custom_data: { userId: dee.id, sig: accountTag(api.app.get(CONFIG).jwtSecret, dee.id) } };
    await paddleHook({ event_type: 'transaction.completed', data: { ...paid, id: 'txn_dee_1', subscription_id: 'sub_dee' } });
    expect(await api.db.collection('trybe_orders').countDocuments({ userId: dee.id })).toBe(0);
  });

  it('reports App Store payments from RevenueCat, retries until Trybe answers, and treats 409 as done', async () => {
    const eve = await attributed('eve', vid);
    const base = { app_user_id: eve.id, store: 'APP_STORE', environment: 'PRODUCTION', currency: 'USD', entitlement_ids: ['plus'] };
    // The free week's start pays nothing; the first charge after it is a renewal.
    await rcHook({ ...base, id: 'rc_1', type: 'INITIAL_PURCHASE', period_type: 'TRIAL', transaction_id: 'apple_1', price_in_purchased_currency: 0, purchased_at_ms: Date.parse('2026-12-01T10:00:00Z') });
    await rcHook({ ...base, id: 'rc_2', type: 'RENEWAL', period_type: 'NORMAL', transaction_id: 'apple_2', price_in_purchased_currency: 11.99, purchased_at_ms: Date.parse('2026-12-08T10:00:00Z') });
    // Coach credits bought in the app: never reported.
    await rcHook({ ...base, id: 'rc_3', type: 'NON_RENEWING_PURCHASE', entitlement_ids: null, transaction_id: 'apple_3', price_in_purchased_currency: 4.99, purchased_at_ms: Date.parse('2026-12-09T10:00:00Z') });
    const rows = await api.db.collection('trybe_orders').find({ userId: eve.id }).toArray();
    expect(rows.map((row) => row['orderId'])).toEqual(['apple_2']);

    sent.length = 0;
    answer = 503;
    expect(await drain()).toBe(0);
    expect((await api.db.collection('trybe_orders').findOne({ orderId: 'apple_2' }))).toMatchObject({ status: 'pending', attempts: 1, lastStatus: 503 });
    // Not due again yet.
    expect(await drain()).toBe(0);
    expect(sent).toHaveLength(1);
    // Trybe had it all along (the earlier answer was lost): done.
    await api.db.collection('trybe_orders').updateOne({ orderId: 'apple_2' }, { $set: { nextAt: new Date(0).toISOString() } });
    answer = 409;
    expect(await drain()).toBe(1);
    expect(await api.db.collection('trybe_orders').findOne({ orderId: 'apple_2' })).toMatchObject({ status: 'sent', attempts: 2 });
    answer = 200;

    // A refund from Apple support.
    await rcHook({ ...base, id: 'rc_4', type: 'CANCELLATION', cancel_reason: 'CUSTOMER_SUPPORT', transaction_id: 'apple_2', price_in_purchased_currency: -11.99 });
    sent.length = 0;
    await drain();
    expect(sent).toEqual([{ path: '/orders/refunds', body: { apiKey: 'sk_test_trybe', orderId: 'apple_2', refundId: 'rc_4', amount: 11.99, currency: 'USD' } }]);
  });

  it('sends nothing without the key, and deleting the account removes its queue', async () => {
    const fay = await attributed('fay', vid);
    Object.assign(api.app.get(CONFIG), { trybeOrdersApiKey: undefined });
    await rcHook({ app_user_id: fay.id, store: 'APP_STORE', environment: 'PRODUCTION', currency: 'USD', id: 'rc_f1', type: 'INITIAL_PURCHASE', transaction_id: 'apple_f1', price_in_purchased_currency: 11.99, purchased_at_ms: Date.now() });
    sent.length = 0;
    expect(await drain()).toBe(0);
    expect(sent).toHaveLength(0);
    expect(await api.db.collection('trybe_orders').countDocuments({ userId: fay.id })).toBe(1);
    Object.assign(api.app.get(CONFIG), { trybeOrdersApiKey: 'sk_test_trybe' });

    expect((await api.call(fay, 'POST', '/account/delete', { password: fay.password })).status).toBe(200);
    expect(await api.db.collection('trybe_orders').countDocuments({ userId: fay.id })).toBe(0);
  });

  it('LP-341: keeps a link code sent without consent, keeps its payments for the creator and sends Trybe nothing', async () => {
    // A sign-up from /join?trybe=… with marketing cookies declined: a code and a time, no visitor ID.
    const email = `gus-${randomUUID().slice(0, 8)}@int.test`;
    const password = `pw-${randomUUID()}`;
    const from = { 'X-Forwarded-For': `10.${randomBytes(3).join('.')}` };
    const clickedAt = new Date(Date.now() - 60_000).toISOString();
    expect((await api.signUp({ email, password, name: 'Gus', trybeCode: 'GusVid01', trybeClickedAt: clickedAt } as never, from)).status).toBeLessThan(300);
    const user = await api.db.collection('users').findOne({ email });
    expect(user?.['attribution']).toEqual({ at: expect.any(Date), trybeCode: 'GusVid01', clickedAt: new Date(clickedAt) });
    const gus = { id: String(user!._id), email, password, ...(await api.call<{ accessToken: string; refreshToken: string }>(null, 'POST', '/auth/login', { email, password }, from)).body };
    expect(JSON.stringify((await api.call(gus, 'GET', '/auth/me')).body)).not.toContain('GusVid01');

    subscription = { ...subscription, id: 'sub_gus', customer_id: 'ctm_gus', custom_data: { userId: gus.id, sig: accountTag(api.app.get(CONFIG).jwtSecret, gus.id) } };
    const paid = { id: 'txn_gus_1', status: 'completed', subscription_id: 'sub_gus', currency_code: 'EUR', billed_at: '2026-12-10T10:00:00Z', details: { totals: { total: '1199', grand_total: '1199' } } };
    expect((await paddleHook({ event_type: 'transaction.paid', data: { ...paid, status: 'paid' } })).status).toBe(200);
    expect((await paddleHook({ event_type: 'transaction.completed', data: paid })).status).toBe(200);
    await paddleHook({ event_type: 'adjustment.created', data: { id: 'adj_gus_1', action: 'refund', status: 'approved', transaction_id: 'txn_gus_1', subscription_id: 'sub_gus', currency_code: 'EUR', totals: { total: '500' } } });
    // A store renewal, and a top-up that is never Plus.
    const base = { app_user_id: gus.id, store: 'PLAY_STORE', environment: 'PRODUCTION', currency: 'EUR', entitlement_ids: ['plus'] };
    await rcHook({ ...base, id: 'rc_g1', type: 'RENEWAL', transaction_id: 'GPA.1234-5678', price_in_purchased_currency: 11.99, purchased_at_ms: Date.parse('2026-12-11T10:00:00Z') });
    await rcHook({ ...base, id: 'rc_g2', type: 'NON_RENEWING_PURCHASE', entitlement_ids: null, transaction_id: 'GPA.9999', price_in_purchased_currency: 4.99, purchased_at_ms: Date.now() });

    expect(await api.db.collection('trybe_orders').countDocuments({ userId: gus.id })).toBe(0);
    const kept = await api.db.collection('code_payments').find({ userId: gus.id }).sort({ kind: 1, orderTime: 1 }).toArray();
    expect(kept.map((row) => [row['kind'], row['provider'], row['orderId'], row['amountCents'], row['currency']])).toEqual([
      ['order', 'paddle', 'txn_gus_1', 1199, 'EUR'],
      ['order', 'google', 'GPA.1234-5678', 1199, 'EUR'],
      ['refund', 'paddle', 'txn_gus_1', 500, 'EUR'],
    ]);
    expect(kept.every((row) => /^nv_[a-f0-9]{32}$/.test(row['paymentId']))).toBe(true);
    sent.length = 0;
    await drain();
    expect(sent).toHaveLength(0);

    // The stubbed Paddle cannot cancel; the subscription is over already for this test.
    await api.db.collection('billing_customers').updateOne({ userId: gus.id }, { $set: { status: 'canceled' } });
    expect((await api.call(gus, 'POST', '/account/delete', { password })).status).toBe(200);
    expect(await api.db.collection('code_payments').countDocuments({ userId: gus.id })).toBe(0);
  });
});
