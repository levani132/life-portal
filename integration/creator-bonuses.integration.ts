/**
 * LP-331: creators' Manual Bonuses. A sign-up keeps the creator link's code and click time (never
 * shown); the developer's list owes the payments Trybe's 7-day window did not credit, settled for
 * 14 days, at the commission rate; marking a line as sent is idempotent and never pays a payment
 * twice; a later refund comes off the next list. Trybe's Brand API is stubbed.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import type { CreatorBonusList, CreatorBonusSent } from '@life-portal/shared-types';
import { CONFIG } from '../apps/api/src/config/configuration';
import { TrybeBrandClient } from '../apps/api/src/creators/trybe-brand';
import { startApi, type TestApi } from './harness';

let api: TestApi;
beforeAll(async () => {
  api = await startApi();
  const trybe = api.app.get(TrybeBrandClient);
  trybe.codeCreators = async () => ({ ok: true, body: { codes: { AnaVid01: { id: 'creator_ana', name: 'Ana' } }, partial: false } });
  trybe.performance = async (creatorId, start, end) => ({ ok: true, body: { figures: { startDate: start, endDate: end, earningsCents: 240, trybeConversions: 1, trybeGmvCents: 1199, newSubmissions: 0 } } });
});
afterAll(() => api?.close());

const DAY = 86_400_000;
const iso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString();

async function signedUp(name: string, extra: Record<string, unknown>) {
  const email = `${name}-${randomUUID().slice(0, 8)}@int.test`;
  const password = `pw-${randomUUID()}`;
  const from = { 'X-Forwarded-For': `10.${randomBytes(3).join('.')}` };
  expect((await api.signUp({ email, password, name, ...extra } as never, from)).status).toBeLessThan(300);
  const login = await api.call<{ accessToken: string; refreshToken: string }>(null, 'POST', '/auth/login', { email, password }, from);
  const id = JSON.parse(Buffer.from(login.body.accessToken.split('.')[1], 'base64url').toString()).sub as string;
  return { id, email, accessToken: login.body.accessToken, refreshToken: login.body.refreshToken };
}

let seq = 0;
async function payment(userId: string, kind: 'order' | 'refund', orderTime: string, amountCents: number, orderId?: string) {
  seq += 1;
  const row = { userId, kind, provider: 'paddle', orderId: orderId ?? `txn_${seq}`, refundId: kind === 'refund' ? `adj_${seq}` : '', amountCents, currency: 'USD', vid: 'vid-1234567890', orderTime, status: 'sent', attempts: 1, nextAt: orderTime };
  const { insertedId } = await api.db.collection('trybe_orders').insertOne(row);
  return { id: String(insertedId), orderId: row.orderId };
}

describe('creator bonuses', () => {
  it('keeps the link click at sign-up, lists what Trybe did not credit, and pays each payment once', async () => {
    const owner = await api.account('owner');
    api.app.get<{ developerUserId?: string }>(CONFIG).developerUserId = owner.id;

    const clickedAt = new Date(Date.now() - 60 * DAY).toISOString();
    const cy = await signedUp('cy', { trybeVid: 'vid-1234567890', trybeCode: 'AnaVid01', trybeClickedAt: clickedAt });
    const row = await api.db.collection('users').findOne({ email: cy.email });
    expect(row?.['attribution']).toEqual({ trybeVid: 'vid-1234567890', at: expect.any(Date), trybeCode: 'AnaVid01', clickedAt: new Date(clickedAt) });
    expect(JSON.stringify((await api.call(cy, 'GET', '/auth/me')).body)).not.toContain('AnaVid01');
    // A code that does not look like one is dropped; the sign-up goes through.
    const dee = await signedUp('dee', { trybeCode: '<script>', trybeClickedAt: clickedAt });
    expect((await api.db.collection('users').findOne({ email: dee.email }))?.['attribution']).toBeUndefined();

    const credited = await payment(cy.id, 'order', iso(55 * DAY), 1199); // within 7 days of the click
    const owed = await payment(cy.id, 'order', iso(30 * DAY), 1199);
    await payment(cy.id, 'order', iso(3 * DAY), 1199); // not settled yet
    void credited;

    expect((await api.call(cy, 'GET', '/creators/admin/bonuses')).status).toBe(403);
    const list = await api.call<CreatorBonusList>(owner, 'GET', '/creators/admin/bonuses');
    expect(list.status).toBe(200);
    expect(list.body).toMatchObject({ rateBp: 2000, credited: 1, unknownCodes: [], history: [] });
    expect(JSON.stringify(list.body)).not.toContain(cy.id);
    const [ana] = list.body.creators;
    expect(ana).toMatchObject({ creatorId: 'creator_ana', name: 'Ana', trybe: { earningsCents: 240 } });
    expect(ana.lines[0]).toMatchObject({ currency: 'USD', grossCents: 240, amountCents: 240, waiting: { count: 1, commissionCents: 240 } });
    expect(ana.lines[0].payments.map((item) => item.id)).toEqual([owed.id]);

    const mark = { creatorId: 'creator_ana', currency: 'USD', requestId: randomUUID(), paymentIds: [owed.id], amountCents: 240 };
    expect((await api.call(owner, 'POST', '/creators/admin/bonuses/sent', { ...mark, amountCents: 239 })).status).toBe(409);
    const sent = await api.call<CreatorBonusSent>(owner, 'POST', '/creators/admin/bonuses/sent', mark);
    expect(sent.status).toBe(200);
    expect(sent.body).toMatchObject({ creatorId: 'creator_ana', creatorName: 'Ana', currency: 'USD', amountCents: 240, payments: 1 });
    // The same press again is the same bonus; a new press for the same payments is refused.
    expect((await api.call<CreatorBonusSent>(owner, 'POST', '/creators/admin/bonuses/sent', mark)).body.id).toBe(sent.body.id);
    expect((await api.call(owner, 'POST', '/creators/admin/bonuses/sent', { ...mark, requestId: randomUUID() })).status).toBeGreaterThanOrEqual(400);
    expect(await api.db.collection('creator_bonuses').countDocuments({})).toBe(1);

    const after = await api.call<CreatorBonusList>(owner, 'GET', '/creators/admin/bonuses');
    expect(after.body.creators[0].lines[0].payments).toEqual([]);
    expect(after.body.history.map((item) => item.id)).toEqual([sent.body.id]);

    // A refund of the paid payment comes off the next list; the rate is the developer's to change.
    await payment(cy.id, 'refund', iso(DAY), 1199, owed.orderId);
    const next = await payment(cy.id, 'order', iso(20 * DAY), 5000);
    expect((await api.call(cy, 'PUT', '/creators/admin/bonuses/rate', { rateBp: 1000 })).status).toBe(403);
    expect((await api.call(owner, 'PUT', '/creators/admin/bonuses/rate', { rateBp: 20_000 })).status).toBe(400);
    expect((await api.call(owner, 'PUT', '/creators/admin/bonuses/rate', { rateBp: 1000 })).status).toBe(200);
    const withRefund = await api.call<CreatorBonusList>(owner, 'GET', '/creators/admin/bonuses');
    expect(withRefund.body.rateBp).toBe(1000);
    expect(withRefund.body.creators[0].lines[0]).toMatchObject({ grossCents: 500, deductedCents: 240, amountCents: 260, carryCents: 0 });
    expect(withRefund.body.creators[0].lines[0].payments.map((item) => item.id)).toEqual([next.id]);
  });
});
