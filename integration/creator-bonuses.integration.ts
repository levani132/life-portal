/**
 * LP-331: creators' Manual Bonuses. A sign-up keeps the creator link's code and click time (never
 * shown); the developer's list owes the payments Trybe's 7-day window did not credit, settled for
 * 14 days, at the commission rate; marking a line as sent is idempotent and never pays a payment
 * twice; a later refund comes off the next list. Trybe's Brand API is stubbed.
 *
 * LP-333: a click the signed-in person makes later is kept (never shown) and a payment within 7
 * days of it is Trybe's, not a bonus; when Trybe credits more than the known clicks explain, the
 * creator's bonus is held until the developer confirms.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import type { CreatorBonusList, CreatorBonusSent } from '@life-portal/shared-types';
import { CONFIG } from '../apps/api/src/config/configuration';
import { codePaymentId } from '../apps/api/src/billing/trybe-rules';
import { TrybeBrandClient } from '../apps/api/src/creators/trybe-brand';
import { startApi, type TestApi } from './harness';

let api: TestApi;
/** What the stubbed creator performance answers; `undefined` is Trybe being unreachable. */
let figures: { trybeConversions: number; trybeGmvCents: number } | undefined = { trybeConversions: 0, trybeGmvCents: 0 };
beforeAll(async () => {
  api = await startApi();
  const trybe = api.app.get(TrybeBrandClient);
  trybe.codeCreators = async () => ({ ok: true, body: { codes: { AnaVid01: { id: 'creator_ana', name: 'Ana' }, AnaVid02: { id: 'creator_ana', name: 'Ana' } }, partial: false } });
  trybe.performance = async (_creatorId, start, end) =>
    figures ? { ok: true, body: { figures: { startDate: start, endDate: end, earningsCents: 240, newSubmissions: 0, ...figures } } } : { ok: false, reason: 'error' };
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
    expect(ana).toMatchObject({ creatorId: 'creator_ana', name: 'Ana', trybe: { earningsCents: 240, expectedConversions: 0 } });
    expect(ana.held).toBeUndefined();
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

  it('keeps later clicks, leaves what they credit to Trybe, and holds a bonus Trybe credited more of', async () => {
    const owner = await api.account('owner');
    api.app.get<{ developerUserId?: string }>(CONFIG).developerUserId = owner.id;
    figures = { trybeConversions: 0, trybeGmvCents: 0 };

    const eve = await signedUp('eve', { trybeVid: 'vid-1234567890', trybeCode: 'AnaVid01', trybeClickedAt: new Date(Date.now() - 90 * DAY).toISOString() });
    // Eve opens another of Ana's videos while signed in; a bad code records nothing.
    expect((await api.call(eve, 'POST', '/creators/click', { code: 'AnaVid02', clickedAt: new Date().toISOString() })).status).toBe(204);
    expect((await api.call(eve, 'POST', '/creators/click', { code: '<bad>' })).status).toBe(204);
    const row = await api.db.collection('users').findOne({ email: eve.email });
    const clicks = (row?.['attribution'] as { clicks?: { code: string }[] }).clicks ?? [];
    expect(clicks.map((click) => click.code)).toEqual(['AnaVid02']);
    expect(JSON.stringify((await api.call(eve, 'GET', '/auth/me')).body)).not.toContain('AnaVid02');
    // Move the click back in time, so payments around it are settled.
    const clickAt = new Date(Date.now() - 40 * DAY);
    await api.db.collection('users').updateOne({ _id: row!._id }, { $set: { 'attribution.clicks': [{ code: 'AnaVid02', from: clickAt, to: clickAt }] } });

    const covered = await payment(eve.id, 'order', iso(37 * DAY), 1199); // 3 days after the later click: Trybe's
    const owed = await payment(eve.id, 'order', iso(45 * DAY), 1199); // before it, long after the sign-up click: owed
    const list = await api.call<CreatorBonusList>(owner, 'GET', '/creators/admin/bonuses');
    const ana = list.body.creators.find((item) => item.creatorId === 'creator_ana')!;
    const ids = ana.lines[0].payments.map((item) => item.id);
    expect(ids).toContain(owed.id);
    expect(ids).not.toContain(covered.id);
    expect(ana.trybe?.expectedConversions).toBe(1);
    expect(ana.held).toBeUndefined();

    // Trybe shows more than the clicks explain: held, and marking needs the confirm.
    figures = { trybeConversions: 3, trybeGmvCents: 3597 };
    const held = await api.call<CreatorBonusList>(owner, 'GET', '/creators/admin/bonuses');
    const heldAna = held.body.creators.find((item) => item.creatorId === 'creator_ana')!;
    expect(heldAna.held).toEqual({ why: 'conversions', extraConversions: 2 });
    const line = heldAna.lines[0];
    const mark = { creatorId: 'creator_ana', currency: 'USD', requestId: randomUUID(), paymentIds: line.payments.map((item) => item.id), amountCents: line.amountCents };
    const refused = await api.call<{ code: string }>(owner, 'POST', '/creators/admin/bonuses/sent', mark);
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe('BONUS_HELD');

    // Trybe unreachable: held too.
    figures = undefined;
    const down = await api.call<CreatorBonusList>(owner, 'GET', '/creators/admin/bonuses');
    expect(down.body.creators.find((item) => item.creatorId === 'creator_ana')!.held).toEqual({ why: 'unavailable' });
    expect((await api.call(owner, 'POST', '/creators/admin/bonuses/sent', mark)).status).toBe(409);

    const sent = await api.call<CreatorBonusSent>(owner, 'POST', '/creators/admin/bonuses/sent', { ...mark, acknowledgeMismatch: true });
    expect(sent.status).toBe(200);
    expect(sent.body.heldWhy).toBe('unavailable');
    figures = { trybeConversions: 0, trybeGmvCents: 0 };
  });

  it('LP-341: owes every payment of an account with a link code but no visitor ID, and expects Trybe credited none', async () => {
    const owner = await api.account('owner');
    api.app.get<{ developerUserId?: string }>(CONFIG).developerUserId = owner.id;
    figures = { trybeConversions: 0, trybeGmvCents: 0 };
    expect((await api.call(owner, 'PUT', '/creators/admin/bonuses/rate', { rateBp: 2000 })).status).toBe(200);

    // Signed up from Ben's link with cookies declined: the code, no visitor ID.
    const fin = await signedUp('fin', { trybeCode: 'BenVid01', trybeClickedAt: iso(70 * DAY) });
    const trybe = api.app.get(TrybeBrandClient);
    const before = trybe.codeCreators;
    trybe.codeCreators = async () => ({ ok: true, body: { codes: { AnaVid01: { id: 'creator_ana', name: 'Ana' }, AnaVid02: { id: 'creator_ana', name: 'Ana' }, BenVid01: { id: 'creator_ben', name: 'Ben' } }, partial: false } });

    // The Paddle payments as billing keeps them (the webhook path is covered in trybe.integration.ts).
    const keep = async (orderId: string, orderTime: string) => {
      const paymentId = codePaymentId('paddle', orderId);
      await api.db.collection('code_payments').insertOne({ userId: fin.id, kind: 'order', provider: 'paddle', orderId, refundId: '', paymentId, amountCents: 1199, currency: 'USD', orderTime });
      return paymentId;
    };
    const firstWeek = await keep('txn_fin_1', iso(66 * DAY)); // 4 days after the click: Trybe would credit it, but never heard of it
    const renewal = await keep('txn_fin_2', iso(36 * DAY));
    await keep('txn_fin_3', iso(6 * DAY)); // not settled yet

    const list = await api.call<CreatorBonusList>(owner, 'GET', '/creators/admin/bonuses');
    const ben = list.body.creators.find((item) => item.creatorId === 'creator_ben')!;
    expect(ben.lines[0].payments.map((item) => item.id)).toEqual([firstWeek, renewal]);
    expect(ben.lines[0]).toMatchObject({ currency: 'USD', grossCents: 480, amountCents: 480, waiting: { count: 1 } });
    expect(ben.trybe).toMatchObject({ expectedConversions: 0, expectedGmv: [] });
    expect(ben.held).toBeUndefined();
    expect(JSON.stringify(list.body)).not.toContain('txn_fin');

    const mark = { creatorId: 'creator_ben', currency: 'USD', requestId: randomUUID(), paymentIds: [firstWeek, renewal], amountCents: 480 };
    const sent = await api.call<CreatorBonusSent>(owner, 'POST', '/creators/admin/bonuses/sent', mark);
    expect(sent.status).toBe(200);
    expect((await api.call(owner, 'POST', '/creators/admin/bonuses/sent', { ...mark, requestId: randomUUID() })).status).toBeGreaterThanOrEqual(400);
    const after = await api.call<CreatorBonusList>(owner, 'GET', '/creators/admin/bonuses');
    expect(after.body.creators.find((item) => item.creatorId === 'creator_ben')!.lines[0].payments).toEqual([]);
    trybe.codeCreators = before;
  });
});
