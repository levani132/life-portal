/**
 * LP-355: a creator's bio link, `lifeportal.one/c/<name>`. The name defaults to their username,
 * may be changed once (the old one keeps working for 90 days), is unique and never reserved; the
 * open read names only the code of their newest approved video. Visits and sign-ups through it are
 * counted apart. Trybe's Brand API is stubbed.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import type { CreatorBioTarget, CreatorStatsDetail, CreatorStatsList, MyCreatorStats } from '@life-portal/shared-types';
import { CONFIG } from '../apps/api/src/config/configuration';
import { TrybeBrandClient } from '../apps/api/src/creators/trybe-brand';
import { startApi, type TestApi } from './harness';

const ANA = { id: 'creator_1a2b3c4d-1111-4a2b-8c3d-0123456789ab', name: 'Ana Bio' };
const BEN = { id: 'creator_2b3c4d5e-2222-4b3c-9d4e-0123456789ab', name: 'Ben Bio' };
const BROWSER = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)';

let api: TestApi;
beforeAll(async () => {
  api = await startApi();
  const trybe = api.app.get(TrybeBrandClient);
  trybe.submissions = async () => ({
    ok: true,
    body: {
      items: [
        { id: 'b1', code: 'AnaOld01', creator: ANA, status: 'approved', submittedAt: '2026-12-01T10:00:00Z' },
        { id: 'b2', code: 'AnaNew01', creator: ANA, status: 'approved', submittedAt: '2026-12-10T10:00:00Z' },
        { id: 'b3', code: 'AnaPend1', creator: ANA, status: 'pending', submittedAt: '2026-12-11T10:00:00Z' },
        { id: 'b4', code: 'BenVid01', creator: BEN, status: 'approved', submittedAt: '2026-12-11T10:00:00Z' },
      ],
      partial: false,
    },
  });
  trybe.submission = async () => ({ ok: false, reason: 'not_found' });
  trybe.creators = async () => ({ ok: true, body: [ANA, BEN] });
  trybe.performance = async (_id, start, end) => ({ ok: true, body: { figures: { startDate: start, endDate: end, earningsCents: 0, trybeConversions: 0, trybeGmvCents: 0, newSubmissions: 0 } } });
  trybe.codeCreators = async () => ({ ok: true, body: { codes: { AnaOld01: ANA, AnaNew01: ANA, AnaPend1: ANA, BenVid01: BEN }, partial: false } });
});
afterAll(() => api?.close());

const visit = (body: unknown) => fetch(`${api.url}/public/visit`, { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': BROWSER }, body: JSON.stringify(body) });
const resolve = async (name: string) => (await api.call<CreatorBioTarget>(null, 'GET', `/public/creators/bio/${name}`)).body;

async function creator(owner: Awaited<ReturnType<TestApi['account']>>, label: string, trybeCreatorId: string) {
  const person = await api.account(label);
  expect((await api.call(person, 'POST', '/creators/me', { name: label, handles: { tiktok: `${label}x` } })).status).toBe(200);
  expect((await api.call(owner, 'POST', `/creators/admin/${person.id}/approve`, {})).status).toBe(200);
  expect((await api.call(owner, 'PUT', `/creators/admin/${person.id}/trybe`, { trybeCreatorId })).status).toBe(200);
  return person;
}

it('gives a creator a bio link to their newest approved video, changeable once, unique, counted apart', async () => {
  const owner = await api.account('owner');
  api.app.get<{ developerUserId?: string }>(CONFIG).developerUserId = owner.id;
  const ana = await creator(owner, 'anabio', ANA.id);
  const ben = await creator(owner, 'benbio', BEN.id);

  // The default name, from the username, once linked and approved.
  const first = await api.call<MyCreatorStats>(ana, 'GET', '/creators/me/stats');
  if (!first.body.linked || !first.body.bioLink) throw new Error('expected a bio link');
  const original = first.body.bioLink.name;
  expect(original).toMatch(/^[a-z0-9_]{3,30}$/);
  expect(first.body.bioLink).toMatchObject({ url: `https://lifeportal.one/c/${original}`, canChange: true, counts: { visits: 0, signups: 0, trials: 0, paying: 0 } });

  // The open read: the newest approved video's code (not the newer pending one), nothing else.
  expect(await resolve(original)).toEqual({ code: 'AnaNew01' });
  expect(await resolve('nobody_here')).toEqual({});
  expect(await resolve('AB')).toEqual({});

  // Changed once; the old name keeps working; a second change, a taken, reserved or bad name: refused.
  expect((await api.call(ana, 'PUT', '/creators/me/bio-name', { name: 'ana_eats' })).body).toMatchObject({ name: 'ana_eats', url: 'https://lifeportal.one/c/ana_eats' });
  expect(await resolve('ana_eats')).toEqual({ code: 'AnaNew01' });
  expect(await resolve(original)).toEqual({ code: 'AnaNew01' });
  expect((await api.call(ana, 'PUT', '/creators/me/bio-name', { name: 'ana_again' })).body).toMatchObject({ code: 'ALREADY_CHANGED' });
  expect((await api.call(ben, 'PUT', '/creators/me/bio-name', { name: 'ana_eats' })).body).toMatchObject({ code: 'NAME_TAKEN' });
  expect((await api.call(ben, 'PUT', '/creators/me/bio-name', { name: original })).body).toMatchObject({ code: 'NAME_TAKEN' });
  expect((await api.call(ben, 'PUT', '/creators/me/bio-name', { name: 'admin' })).body).toMatchObject({ code: 'NAME_TAKEN' });
  expect((await api.call(ben, 'PUT', '/creators/me/bio-name', { name: 'Ben-Bio' })).body).toMatchObject({ code: 'BAD_NAME' });
  const after = await api.call<MyCreatorStats>(ana, 'GET', '/creators/me/stats');
  expect(after.body.linked && after.body.bioLink).toMatchObject({ name: 'ana_eats', canChange: false });

  // Not an approved creator: no link, and no name resolves for them.
  const pending = await api.account('pendbio');
  expect((await api.call(pending, 'POST', '/creators/me', { name: 'Pend', handles: { tiktok: 'pendbio' } })).status).toBe(200);
  expect((await api.call(pending, 'PUT', '/creators/me/bio-name', { name: 'pend_bio' })).status).toBe(404);

  // Visits and a sign-up through the bio link are counted apart (and on the video too).
  expect((await visit({ page: 'join', trybe: 'AnaNew01', via: 'bio' })).status).toBe(204);
  expect((await visit({ page: 'join', trybe: 'AnaNew01', via: 'bio' })).status).toBe(204);
  expect((await visit({ page: 'join', trybe: 'AnaNew01' })).status).toBe(204);
  expect((await visit({ page: 'join', trybe: 'AnaNew01', via: 'elsewhere' })).status).toBe(204);
  const email = `bio-${randomUUID().slice(0, 8)}@int.test`;
  const from = { 'X-Forwarded-For': `10.${randomBytes(3).join('.')}` };
  expect((await api.signUp({ email, password: `pw-${randomUUID()}`, name: 'Kim', trybeCode: 'AnaNew01', trybeClickedAt: new Date().toISOString(), trybeVia: 'bio' } as never, from)).status).toBeLessThan(300);
  const user = await api.db.collection('users').findOne({ email });
  expect(user?.['attribution']).toMatchObject({ trybeCode: 'AnaNew01', via: 'bio' });
  await new Promise((done) => setTimeout(done, 200));

  const mine = await api.call<MyCreatorStats>(ana, 'GET', '/creators/me/stats');
  if (!mine.body.linked) throw new Error('expected linked');
  expect(mine.body.bioLink?.counts).toEqual({ visits: 2, signups: 1, trials: 0, paying: 0 });
  expect(mine.body.videos.find((video) => video.code === 'AnaNew01')?.counts).toMatchObject({ visits: 4, signups: 1 });

  // The developer: a bio row on the creator and in the list.
  const detail = await api.call<CreatorStatsDetail>(owner, 'GET', `/creators/admin/performance/${ANA.id}`);
  expect(detail.body).toMatchObject({ bioName: 'ana_eats', bio: { visits: 2, signups: 1 } });
  const list = await api.call<CreatorStatsList>(owner, 'GET', '/creators/admin/performance');
  expect(list.body.creators.find((row) => row.creatorId === ANA.id)?.bio).toMatchObject({ visits: 2, signups: 1 });
  expect(list.body.creators.find((row) => row.creatorId === BEN.id)?.bio).toBeUndefined();
});
