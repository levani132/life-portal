/**
 * LP-332: Menu → Creators → Performance. Link visits are counted per day and code from the public
 * visit beacon (no person); sign-ups, trials, paying customers, revenue and retention are counted
 * per code from the accounts that came through a creator link, summed per creator, and never name
 * an account. Developer only. Trybe's Brand API is stubbed.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import type { CreatorStatsDetail, CreatorStatsList } from '@life-portal/shared-types';
import { CONFIG } from '../apps/api/src/config/configuration';
import { codePaymentId } from '../apps/api/src/billing/trybe-rules';
import { TrybeBrandClient } from '../apps/api/src/creators/trybe-brand';
import { startApi, type TestApi } from './harness';

let api: TestApi;
beforeAll(async () => {
  api = await startApi();
  const trybe = api.app.get(TrybeBrandClient);
  const creator = { id: 'creator_ana', name: 'Ana' };
  trybe.submissions = async () => ({
    ok: true,
    body: {
      items: [
        { id: 'sub_1', code: 'StatVid1', creator, videoUrl: 'https://www.tiktok.com/@ana/video/1' },
        { id: 'sub_2', code: 'StatVid2', creator },
      ],
      partial: false,
    },
  });
  trybe.submission = async (id) => (id === 'sub_2' ? { ok: true, body: { id, code: 'StatVid2', creator, views: 321 } } : { ok: false, reason: 'not_found' });
  trybe.creators = async () => ({ ok: true, body: [{ ...creator, joinedAt: '2026-06-01T00:00:00Z' }, { id: 'creator_ben', name: 'Ben' }] });
  trybe.performance = async (_id, start, end) => ({ ok: true, body: { figures: { startDate: start, endDate: end, earningsCents: 500, trybeConversions: 2, trybeGmvCents: 2398, newSubmissions: 0 } } });
  trybe.codeCreators = async () => ({ ok: true, body: { codes: { StatVid1: creator, StatVid2: creator }, partial: false } });
});
afterAll(() => api?.close());

const DAY = 86_400_000;
const BROWSER = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile Safari/604.1';

async function signedUp(name: string, code: string) {
  const email = `${name}-${randomUUID().slice(0, 8)}@int.test`;
  const password = `pw-${randomUUID()}`;
  const from = { 'X-Forwarded-For': `10.${randomBytes(3).join('.')}` };
  expect((await api.signUp({ email, password, name, trybeVid: 'vid-1234567890', trybeCode: code, trybeClickedAt: new Date().toISOString() } as never, from)).status).toBeLessThan(300);
  const row = await api.db.collection('users').findOne({ email });
  return String(row!._id);
}

let seq = 0;
async function payment(userId: string, daysAgo: number, amountCents = 1199, kind: 'order' | 'refund' = 'order', orderId?: string) {
  seq += 1;
  const at = new Date(Date.now() - daysAgo * DAY).toISOString();
  const row = { userId, kind, provider: 'paddle', orderId: orderId ?? `stat_${seq}`, refundId: kind === 'refund' ? `adj_${seq}` : '', amountCents, currency: 'USD', vid: 'vid-1234567890', orderTime: at, status: 'sent', attempts: 1, nextAt: at };
  await api.db.collection('trybe_orders').insertOne(row);
  return row.orderId;
}

const visit = (body: unknown, userAgent = BROWSER) =>
  fetch(`${api.url}/public/visit`, { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': userAgent }, body: JSON.stringify(body) });

it('counts each code from link visit to money, sums them per creator, and names no one', async () => {
  const owner = await api.account('owner');
  api.app.get<{ developerUserId?: string }>(CONFIG).developerUserId = owner.id;

  // Link visits: counted per day and code, from any visitor, never a crawler or a made-up code.
  for (let i = 0; i < 3; i += 1) expect((await visit({ page: 'join', trybe: 'StatVid1' })).status).toBe(204);
  expect((await visit({ page: 'join', trybe: 'StatVid2' })).status).toBe(204);
  expect((await visit({ page: 'join', trybe: 'StatVid1' }, 'Googlebot/2.1')).status).toBe(204);
  expect((await visit({ page: 'join', trybe: '<bad>' })).status).toBe(204);
  expect((await visit({ page: 'home', trybe: 'StatVid1' })).status).toBe(204);
  await new Promise((resolve) => setTimeout(resolve, 200));
  const rows = await api.db.collection('trybe_link_visits').find().toArray();
  for (const row of rows) expect(Object.keys(row).sort()).toEqual(['_id', 'code', 'count', 'day']);
  expect(rows.filter((row) => row['code'] === 'StatVid1').reduce((sum, row) => sum + (row['count'] as number), 0)).toBe(3);

  // Sign-ups: one pays monthly and renews, one starts a trial and is refunded, one never pays.
  const kim = await signedUp('kim', 'StatVid1');
  const lee = await signedUp('lee', 'StatVid1');
  await signedUp('max', 'StatVid2');
  await payment(kim, 70);
  await payment(kim, 40);
  await payment(kim, 10);
  await api.db.collection('entitlements').updateOne({ userId: lee }, { $set: { trialStartedOn: '2026-11-01' } }, { upsert: true });
  const refunded = await payment(lee, 20);
  await payment(lee, 18, 1199, 'refund', refunded);
  // A page is never counted.
  const page = await signedUp('pg', 'StatVid2');
  await api.db.collection('users').updateOne({ _id: (await api.db.collection('users').findOne({ email: { $regex: '^pg-' } }))!._id }, { $set: { kind: 'page' } });
  await payment(page, 30);

  const nobody = await api.account('nobody');
  expect((await api.call(nobody, 'GET', '/creators/admin/performance')).status).toBe(403);
  expect((await api.call(nobody, 'GET', '/creators/admin/performance/creator_ana')).status).toBe(403);

  const list = await api.call<CreatorStatsList>(owner, 'GET', '/creators/admin/performance');
  expect(list.status).toBe(200);
  const text = JSON.stringify(list.body);
  for (const id of [kim, lee]) expect(text).not.toContain(id);
  const ana = list.body.creators.find((row) => row.creatorId === 'creator_ana')!;
  expect(ana).toMatchObject({ name: 'Ana', submissions: 2, trybe: { trybeConversions: 2, earningsCents: 500 } });
  expect(ana.funnel).toMatchObject({ visits: 4, signups: 3, trials: 1, paying: 1, revenue: [{ currency: 'USD', cents: 3597 }] });
  expect(ana.funnel.month2).toEqual({ eligible: 1, retained: 1 });
  expect(ana.funnel.month3).toEqual({ eligible: 1, retained: 1 });
  expect(list.body.creators.find((row) => row.creatorId === 'creator_ben')).toMatchObject({ submissions: 0, funnel: { signups: 0 } });

  const detail = await api.call<CreatorStatsDetail>(owner, 'GET', '/creators/admin/performance/creator_ana');
  expect(detail.status).toBe(200);
  expect(JSON.stringify(detail.body)).not.toContain(kim);
  expect(detail.body.creator).toMatchObject({ id: 'creator_ana', name: 'Ana', joinedAt: '2026-06-01T00:00:00Z' });
  const byCode = Object.fromEntries(detail.body.submissions.map((item) => [item.code, item]));
  expect(byCode['StatVid1']).toMatchObject({ videoUrl: 'https://www.tiktok.com/@ana/video/1', funnel: { visits: 3, signups: 2, paying: 1 } });
  expect(byCode['StatVid1'].views).toBeUndefined();
  expect(byCode['StatVid2']).toMatchObject({ views: 321, funnel: { visits: 1, signups: 1, paying: 0 } });
  expect((await api.call(owner, 'GET', '/creators/admin/performance/creator_nobody')).status).toBe(404);
});

it('LP-341: counts the payments of an account with a link code but no visitor ID as paying and revenue', async () => {
  const owner = await api.account('owner');
  api.app.get<{ developerUserId?: string }>(CONFIG).developerUserId = owner.id;
  const email = `nia-${randomUUID().slice(0, 8)}@int.test`;
  const from = { 'X-Forwarded-For': `10.${randomBytes(3).join('.')}` };
  // Cookies declined: the code from the link, no visitor ID; Trybe never hears of the payment.
  expect((await api.signUp({ email, password: `pw-${randomUUID()}`, name: 'Nia', trybeCode: 'StatVid2', trybeClickedAt: new Date().toISOString() } as never, from)).status).toBeLessThan(300);
  const nia = String((await api.db.collection('users').findOne({ email }))!._id);
  const at = new Date(Date.now() - 5 * DAY).toISOString();
  await api.db.collection('code_payments').insertOne({ userId: nia, kind: 'order', provider: 'paddle', orderId: 'stat_nia_1', refundId: '', paymentId: codePaymentId('paddle', 'stat_nia_1'), amountCents: 999, currency: 'USD', orderTime: at });

  const detail = await api.call<CreatorStatsDetail>(owner, 'GET', '/creators/admin/performance/creator_ana');
  const vid2 = detail.body.submissions.find((item) => item.code === 'StatVid2')!;
  expect(vid2.funnel).toMatchObject({ signups: 2, paying: 1, revenue: [{ currency: 'USD', cents: 999 }] });
  expect(JSON.stringify(detail.body)).not.toContain(nia);
});
