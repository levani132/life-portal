/**
 * LP-343: Menu → Creator. An approved creator linked to their Trybe creator sees their own videos'
 * counts, their bonuses and Trybe's credit: the developer's numbers for them, narrowed. Never
 * another creator's, never an account. Trybe's Brand API is stubbed.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { TRYBE_MEDIA_PREFIX, type CreatorStatsDetail, type CreatorVideoMedia, type MyCreatorStats } from '@life-portal/shared-types';
import { CONFIG } from '../apps/api/src/config/configuration';
import { TrybeBrandClient } from '../apps/api/src/creators/trybe-brand';
import { startApi, type TestApi } from './harness';

const ANA = { id: 'creator_0f8fad5b-d9cb-469f-a165-70867728950e', name: 'Ana' };
const BEN = { id: 'creator_7c9e6679-7425-40de-944b-e07fc1f90ae7', name: 'Ben' };

let api: TestApi;
beforeAll(async () => {
  api = await startApi();
  const trybe = api.app.get(TrybeBrandClient);
  trybe.submissions = async () => ({
    ok: true,
    body: {
      items: [
        { id: 'me_1', code: 'MeAnaVid1', creator: ANA, videoUrl: 'https://www.tiktok.com/@ana/video/1', views: 50, thumbnailUrl: 'https://cdn.jointrybe.com/brands/b/submissions/1/thumbnail_1.jpg' },
        { id: 'me_2', code: 'MeAnaVid2', creator: ANA, views: 9 },
        { id: 'me_3', code: 'MeBenVid1', creator: BEN, videoUrl: 'https://www.youtube.com/watch?v=ben', views: 7, thumbnailUrl: 'https://cdn.jointrybe.com/brands/b/submissions/3/thumbnail_3.jpg' },
      ],
      partial: false,
      // LP-345: approved, no code yet.
      uncoded: [
        { id: 'cmxmeana00000000000000001', creator: ANA, title: 'Ana waiting' },
        { id: 'cmxmeben00000000000000001', creator: BEN, title: 'Ben waiting' },
      ],
    },
  });
  // LP-352: the submission itself carries the transcript (and a media link, never passed on).
  trybe.submission = async (id) =>
    id === 'me_1' || id === 'me_3'
      ? { ok: true, body: { id, code: id === 'me_1' ? 'MeAnaVid1' : 'MeBenVid1', creator: id === 'me_1' ? ANA : BEN, firstLine: id === 'me_1' ? 'Ana logs lunch.' : 'Ben lifts heavy.' } }
      : { ok: false, reason: 'not_found' };
  trybe.creators = async () => ({ ok: true, body: [{ ...ANA, joinedAt: '2026-06-01T00:00:00Z' }, BEN] });
  trybe.performance = async (id, start, end) => ({
    ok: true,
    body: { figures: { startDate: start, endDate: end, earningsCents: id === ANA.id ? 500 : 9100, trybeConversions: id === ANA.id ? 2 : 37, trybeGmvCents: 2398, newSubmissions: 0 } },
  });
  trybe.codeCreators = async () => ({ ok: true, body: { codes: { MeAnaVid1: ANA, MeAnaVid2: ANA, MeBenVid1: BEN }, partial: false } });
});
afterAll(() => api?.close());

const DAY = 86_400_000;

async function signedUp(name: string, code: string) {
  const email = `${name}-${randomUUID().slice(0, 8)}@int.test`;
  const from = { 'X-Forwarded-For': `10.${randomBytes(3).join('.')}` };
  expect((await api.signUp({ email, password: `pw-${randomUUID()}`, name, trybeVid: 'vid-1234567890', trybeCode: code, trybeClickedAt: new Date().toISOString() } as never, from)).status).toBeLessThan(300);
  return String((await api.db.collection('users').findOne({ email }))!._id);
}

let seq = 0;
async function payment(userId: string, daysAgo: number, amountCents = 1199) {
  seq += 1;
  const at = new Date(Date.now() - daysAgo * DAY).toISOString();
  await api.db.collection('trybe_orders').insertOne({ userId, kind: 'order', provider: 'paddle', orderId: `me_${seq}`, refundId: '', amountCents, currency: 'USD', vid: 'vid-1234567890', orderTime: at, status: 'sent', attempts: 1, nextAt: at });
}

async function approvedCreator(owner: Awaited<ReturnType<TestApi['account']>>, label: string, trybeCreatorId?: string) {
  const person = await api.account(label);
  expect((await api.call(person, 'POST', '/creators/me', { name: label, handles: { tiktok: label } })).status).toBe(200);
  expect((await api.call(owner, 'POST', `/creators/admin/${person.id}/approve`, {})).status).toBe(200);
  if (trybeCreatorId) expect((await api.call(owner, 'PUT', `/creators/admin/${person.id}/trybe`, { trybeCreatorId })).status).toBe(200);
  return person;
}

it('shows a creator their own numbers, never another creator’s, and refuses everyone else', async () => {
  const owner = await api.account('owner');
  api.app.get<{ developerUserId?: string }>(CONFIG).developerUserId = owner.id;

  // Ana: two sign-ups on her first video (one pays), one on her second. Ben: one paying sign-up.
  const kim = await signedUp('kim', 'MeAnaVid1');
  await signedUp('lee', 'MeAnaVid1');
  await signedUp('max', 'MeAnaVid2');
  const bo = await signedUp('bo', 'MeBenVid1');
  await payment(kim, 20);
  await payment(bo, 20, 4999);
  await api.db.collection('creator_bonuses').insertMany([
    { requestId: `me-a-${randomUUID()}`, creatorId: ANA.id, creatorName: 'Ana', period: '2026-11', currency: 'USD', amountCents: 240, grossCents: 240, rateBp: 2000, paymentIds: [`me_x_${randomUUID()}`], paymentCount: 1, deductions: [], sentAt: new Date('2026-11-03T10:00:00Z'), sentBy: owner.id },
    { requestId: `me-b-${randomUUID()}`, creatorId: BEN.id, creatorName: 'Ben', period: '2026-11', currency: 'GEL', amountCents: 7777, grossCents: 7777, rateBp: 2000, paymentIds: [`me_y_${randomUUID()}`], paymentCount: 1, deductions: [], sentAt: new Date('2026-11-04T10:00:00Z'), sentBy: owner.id },
  ]);

  const ana = await approvedCreator(owner, 'ana', ANA.id);
  await approvedCreator(owner, 'ben', BEN.id);

  const mine = await api.call<MyCreatorStats>(ana, 'GET', '/creators/me/stats');
  expect(mine.status).toBe(200);
  if (!mine.body.linked) throw new Error('expected linked');
  expect(mine.body.totals).toEqual({ visits: 0, signups: 3, trials: 0, paying: 1 });
  expect(mine.body.videos.map((video) => video.code ?? video.title).sort()).toEqual(['Ana waiting', 'MeAnaVid1', 'MeAnaVid2']);
  expect(mine.body.videos.find((video) => video.code === 'MeAnaVid1')).toEqual({
    code: 'MeAnaVid1',
    shareUrl: 'https://lifeportal.one/join?trybe=MeAnaVid1',
    videoUrl: 'https://www.tiktok.com/@ana/video/1',
    thumbnailUrl: 'https://cdn.jointrybe.com/brands/b/submissions/1/thumbnail_1.jpg',
    firstLine: 'Ana logs lunch.',
    counts: { visits: 0, signups: 2, trials: 0, paying: 1 },
  });
  // LP-345: share links for her own videos only; one with no code yet has none.
  expect(mine.body.videos.map((video) => video.shareUrl).filter(Boolean).sort()).toEqual(['https://lifeportal.one/join?trybe=MeAnaVid1', 'https://lifeportal.one/join?trybe=MeAnaVid2']);
  expect(mine.body.videos.find((video) => video.title === 'Ana waiting')).toEqual({ title: 'Ana waiting', counts: { visits: 0, signups: 0, trials: 0, paying: 0 } });
  expect(mine.body.bonuses.sent).toEqual([{ date: '2026-11-03', currency: 'USD', amountCents: 240 }]);
  expect(mine.body.trybe).toMatchObject({ earningsCents: 500, conversions: 2 });
  expect(mine.body.rateBp).toBe(2000);

  // The same numbers as the developer's view of her.
  const detail = await api.call<CreatorStatsDetail>(owner, 'GET', `/creators/admin/performance/${ANA.id}`);
  expect(mine.body.totals).toEqual({ visits: detail.body.funnel.visits, signups: detail.body.funnel.signups, trials: detail.body.funnel.trials, paying: detail.body.funnel.paying });
  expect(mine.body.bonuses.owed).toEqual(detail.body.bonus.owed);
  expect(mine.body.bonuses.owed.length).toBe(1);
  expect(mine.body.bonuses.waiting).toEqual(detail.body.bonus.waiting);

  // Nothing of Ben's, nothing about a person, no revenue.
  const text = JSON.stringify(mine.body);
  for (const hidden of ['MeBenVid1', 'Ben waiting', 'Ben lifts', 'thumbnail_3', 'cmxme', BEN.id, '7777', '9100', 'youtube', kim, bo, 'revenue', 'views']) expect(text).not.toContain(hidden);

  // Not a creator, a pending applicant, a revoked creator: refused.
  const nobody = await api.account('nobody');
  expect((await api.call(nobody, 'GET', '/creators/me/stats')).status).toBe(404);
  const pending = await api.account('pending');
  expect((await api.call(pending, 'POST', '/creators/me', { name: 'Pat', handles: { tiktok: 'pat' } })).status).toBe(200);
  expect((await api.call(pending, 'GET', '/creators/me/stats')).status).toBe(404);
  const gone = await approvedCreator(owner, 'gone', ANA.id);
  expect((await api.call(owner, 'POST', `/creators/admin/${gone.id}/revoke`, {})).status).toBe(200);
  expect((await api.call(gone, 'GET', '/creators/me/stats')).status).toBe(404);
});

it('tells an approved creator not linked to Trybe yet only that', async () => {
  const owner = await api.account('owner');
  api.app.get<{ developerUserId?: string }>(CONFIG).developerUserId = owner.id;
  const cat = await approvedCreator(owner, 'cat');
  const answer = await api.call<MyCreatorStats>(cat, 'GET', '/creators/me/stats');
  expect(answer.status).toBe(200);
  expect(answer.body).toEqual({ linked: false });
});

it('plays only a creator’s own videos, from a fresh link under Trybe’s storage folder (LP-354)', async () => {
  const owner = await api.account('owner');
  const config = api.app.get<{ developerUserId?: string; trybeBrandApiKey?: string }>(CONFIG);
  config.developerUserId = owner.id;
  const before = config.trybeBrandApiKey;
  config.trybeBrandApiKey = 'test-key';
  const trybe = api.app.get(TrybeBrandClient);
  const asked: string[] = [];
  const fetcher = trybe.fetcher;
  // Get a submission: me_1 links into our folder; me_2 points somewhere else.
  trybe.fetcher = async (input) => {
    const url = String(input);
    asked.push(url);
    const id = url.split('/').pop();
    const link = id === 'me_2' ? 'https://evil.example/x.mov' : `${TRYBE_MEDIA_PREFIX}submissions/${id}/video.mov?X-Amz-Signature=${asked.length}`;
    return new Response(JSON.stringify({ id, asset: { url: link, expires_at: '2030-01-01T00:20:00Z' } }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    const ana = await api.account('ana-media');
    expect((await api.call(ana, 'POST', '/creators/me', { name: 'Ana M', handles: { tiktok: 'anamedia' } })).status).toBe(200);
    // Pending: not yet.
    expect((await api.call(ana, 'GET', '/creators/me/videos/MeAnaVid1/media')).status).toBe(404);
    expect((await api.call(owner, 'POST', `/creators/admin/${ana.id}/approve`, {})).status).toBe(200);
    expect((await api.call(owner, 'PUT', `/creators/admin/${ana.id}/trybe`, { trybeCreatorId: ANA.id })).status).toBe(200);

    const first = await api.call<CreatorVideoMedia>(ana, 'GET', '/creators/me/videos/MeAnaVid1/media');
    expect(first.status).toBe(200);
    expect(first.body.url.startsWith(`${TRYBE_MEDIA_PREFIX}submissions/me_1/`)).toBe(true);
    expect(first.body.expiresAt).toBe('2030-01-01T00:20:00.000Z');
    // A fresh link every time: Trybe is asked again.
    const second = await api.call<CreatorVideoMedia>(ana, 'GET', '/creators/me/videos/MeAnaVid1/media');
    expect(second.body.url).not.toBe(first.body.url);

    // Another creator's video, a code nobody has, a link outside the folder: refused.
    expect((await api.call(ana, 'GET', '/creators/me/videos/MeBenVid1/media')).body).toMatchObject({ code: 'NO_VIDEO' });
    expect((await api.call(ana, 'GET', '/creators/me/videos/Nobody01/media')).status).toBe(404);
    expect((await api.call(ana, 'GET', '/creators/me/videos/MeAnaVid2/media')).body).toMatchObject({ code: 'NO_MEDIA' });
    expect(asked.some((url) => url.endsWith('/me_3'))).toBe(false);

    // The developer, on a creator's Performance page; nobody else.
    expect((await api.call<CreatorVideoMedia>(owner, 'GET', `/creators/admin/performance/${BEN.id}/videos/MeBenVid1/media`)).status).toBe(200);
    expect((await api.call(owner, 'GET', `/creators/admin/performance/${ANA.id}/videos/MeBenVid1/media`)).status).toBe(404);
    expect((await api.call(ana, 'GET', `/creators/admin/performance/${BEN.id}/videos/MeBenVid1/media`)).status).toBe(403);
  } finally {
    trybe.fetcher = fetcher;
    config.trybeBrandApiKey = before;
  }
});

