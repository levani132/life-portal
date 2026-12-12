/**
 * LP-344 / LP-349: an applicant is linked to their Trybe creator automatically when exactly one of
 * the program's creators matches their name or a handle, or by pasting a link code. The developer
 * sees how and can unlink; an unlinked creator is not matched again. One Trybe creator is never
 * linked to two applications this way; pasting is limited per day. Trybe's Brand API is stubbed.
 */
import type { CreatorReview, MyCreatorApplication, MyCreatorStats } from '@life-portal/shared-types';
import { CREATOR_SELF_LINK_PER_DAY } from '@life-portal/shared-types';
import { CONFIG } from '../apps/api/src/config/configuration';
import { TrybeBrandClient } from '../apps/api/src/creators/trybe-brand';
import { startApi, type TestApi } from './harness';

const ANA = { id: 'creator_0f8fad5b-d9cb-469f-a165-70867728950e', name: 'Ana Eats' };
const BEN = { id: 'creator_7c9e6679-7425-40de-944b-e07fc1f90ae7', name: 'Benjamin Lifts' };
const KIM = { id: 'creator_3d1a5b2c-2222-4b3c-9d4e-0123456789ab', name: 'Kim Moves' };
const LEO = { id: 'creator_4e2b6c3d-3333-4c4d-8e5f-0123456789ab', name: 'Leonardo', tiktok: 'leo_lifts' };
const MAX1 = { id: 'creator_5f3c7d4e-4444-4d5e-9f60-0123456789ab', name: 'Max Power' };
const MAX2 = { id: 'creator_6a4d8e5f-5555-4e6f-8a71-0123456789ab', name: 'max power' };
const OSCAR = { id: 'creator_7b5e9f60-6666-4f70-9b82-0123456789ab', name: 'Oscar Rides' };
const listed: { id: string; name: string; instagram?: string; tiktok?: string }[] = [];
const CAT = { id: 'creator_9b2e4c1a-1111-4a2b-8c3d-0123456789ab', name: 'Cat' };

let api: TestApi;
let trybeDown = false;
beforeAll(async () => {
  api = await startApi();
  const trybe = api.app.get(TrybeBrandClient);
  trybe.codeCreators = async () =>
    trybeDown
      ? { ok: false, reason: 'error' }
      : {
          ok: true,
          body: {
            codes: { AnaVid01: ANA, BenVid01: BEN, CatVid01: CAT },
            partial: false,
          },
        };
  listed.push({ ...ANA }, { ...BEN, instagram: 'ben.lifts' }, CAT, KIM, LEO, MAX1, MAX2);
  trybe.creators = async () => ({ ok: true, body: [...listed] });
  trybe.submissions = async () => ({ ok: true, body: { items: [], partial: false } });
  trybe.performance = async (_id, start, end) => ({ ok: true, body: { figures: { startDate: start, endDate: end, earningsCents: 0, trybeConversions: 0, trybeGmvCents: 0, newSubmissions: 0 } } });
});
afterAll(() => api?.close());

async function setup() {
  const owner = await api.account('owner');
  api.app.get<{ developerUserId?: string }>(CONFIG).developerUserId = owner.id;
  return owner;
}
async function applicant(label: string, input: Record<string, unknown>) {
  const person = await api.account(label);
  expect((await api.call(person, 'POST', '/creators/me', input)).status).toBe(200);
  return person;
}
const row = async (owner: Awaited<ReturnType<TestApi['account']>>, userId: string) => (await api.call<CreatorReview[]>(owner, 'GET', '/creators/admin')).body.find((item) => item.userId === userId);

it('links a creator whose name matches, while pending; numbers only once approved', async () => {
  const owner = await setup();
  const ana = await applicant('ana', { name: 'Ana K', handles: { tiktok: '@ana_eats' } });
  expect((await api.call<MyCreatorApplication>(ana, 'GET', '/creators/me')).body.trybeLink).toBe('none');

  const linked = await api.call<MyCreatorApplication>(ana, 'POST', '/creators/me/trybe', { link: 'https://lifeportal.one/join?trybe=AnaVid01' });
  expect(linked.status).toBe(200);
  expect(linked.body).toMatchObject({ status: 'pending', trybeLink: 'linked' });
  expect(await row(owner, ana.id)).toMatchObject({ trybeCreatorId: ANA.id, trybeSelfLink: { kind: 'code', creatorName: 'Ana Eats', code: 'AnaVid01' } });
  expect((await row(owner, ana.id))?.trybeSelfLink).not.toHaveProperty('reason');
  // Pending: still no numbers.
  expect((await api.call(ana, 'GET', '/creators/me/stats')).status).toBe(404);
  expect((await api.call(ana, 'POST', '/creators/me/trybe', { link: 'BenVid01' })).body).toMatchObject({ code: 'ALREADY_LINKED' });

  expect((await api.call(owner, 'POST', `/creators/admin/${ana.id}/approve`, {})).status).toBe(200);
  expect((await api.call<MyCreatorStats>(ana, 'GET', '/creators/me/stats')).body).toMatchObject({ linked: true });
});

it('links a mismatch too, flags it for the developer, who can unlink; then the creator can paste again', async () => {
  const owner = await setup();
  const dan = await applicant('dan', { name: 'Dan', handles: { youtube: 'danlifts' }, trybeName: 'Dan R' });
  // A handle from Trybe's creator list counts as a match; the name here does not.
  const linked = await api.call<MyCreatorApplication>(dan, 'POST', '/creators/me/trybe', { link: 'CatVid01' });
  expect(linked.body.trybeLink).toBe('linked');
  expect((await row(owner, dan.id))?.trybeSelfLink).toMatchObject({ kind: 'code', creatorName: 'Cat' });

  // The developer unlinks (pending: unlinking works at any status).
  expect((await api.call(owner, 'PUT', `/creators/admin/${dan.id}/trybe`, { trybeCreatorId: null })).status).toBe(200);
  const after = await row(owner, dan.id);
  expect(after?.trybeCreatorId).toBeUndefined();
  expect(after?.trybeSelfLink).toBeUndefined();
  expect((await api.call<MyCreatorApplication>(dan, 'GET', '/creators/me')).body.trybeLink).toBe('none');
  expect((await api.call<MyCreatorApplication>(dan, 'POST', '/creators/me/trybe', { link: 'CatVid01' })).body.trybeLink).toBe('linked');

  // A handle Trybe's creator list carries matches.
  const ben = await applicant('ben', { name: 'Ben', handles: { instagram: 'Ben.Lifts' } });
  await api.call(ben, 'POST', '/creators/me/trybe', { link: 'BenVid01' });
  expect((await row(owner, ben.id))?.trybeSelfLink).toMatchObject({ kind: 'code', reason: 'instagram' });

  // The developer's own link replaces a self-made one.
  expect((await api.call(owner, 'POST', `/creators/admin/${ben.id}/approve`, {})).status).toBe(200);
  expect((await api.call(owner, 'PUT', `/creators/admin/${ben.id}/trybe`, { trybeCreatorId: BEN.id })).status).toBe(200);
  expect((await row(owner, ben.id))?.trybeSelfLink).toBeUndefined();
});

it('refuses a Trybe creator linked to someone else, unknown codes, unreadable links, Trybe down and the wrong status', async () => {
  const owner = await setup();
  const eve = await applicant('eve', { name: 'Eve', handles: { tiktok: 'eve' } });
  expect((await api.call(eve, 'POST', '/creators/me/trybe', { link: 'AnaVid01' })).body).toMatchObject({ code: 'TRYBE_TAKEN' });
  const unknown = await api.call<{ code: string; message: string }>(eve, 'POST', '/creators/me/trybe', { link: 'https://lifeportal.one/join?trybe=Nope1234' });
  expect(unknown.status).toBe(404);
  expect(unknown.body).toMatchObject({ code: 'UNKNOWN_CODE', message: 'Trybe hasn’t approved this video yet. Try again once it has.' });
  expect((await api.call(eve, 'POST', '/creators/me/trybe', { link: 'https://jointrybe.com/r/abc' })).body).toMatchObject({ code: 'UNREADABLE_LINK' });
  trybeDown = true;
  try {
    const down = await api.call<{ message: string }>(eve, 'POST', '/creators/me/trybe', { link: 'BenVid02' });
    expect(down.status).toBe(503);
    expect(down.body.message).toBe('Couldn’t reach Trybe, try again later.');
  } finally {
    trybeDown = false;
  }
  expect((await api.call<MyCreatorApplication>(eve, 'GET', '/creators/me')).body.trybeLink).toBe('none');

  const nobody = await api.account('nobody');
  expect((await api.call(nobody, 'POST', '/creators/me/trybe', { link: 'CatVid01' })).body).toMatchObject({ code: 'WRONG_STATUS' });
  const fay = await applicant('fay', { name: 'Fay', handles: { tiktok: 'fay' } });
  expect((await api.call(owner, 'POST', `/creators/admin/${fay.id}/decline`, {})).status).toBe(200);
  expect((await api.call(fay, 'POST', '/creators/me/trybe', { link: 'CatVid01' })).body).toMatchObject({ code: 'WRONG_STATUS' });
});

it(`allows ${CREATOR_SELF_LINK_PER_DAY} tries a day`, async () => {
  await setup();
  const gus = await applicant('gus', { name: 'Gus', handles: { tiktok: 'gus' } });
  for (let i = 0; i < CREATOR_SELF_LINK_PER_DAY; i++) expect((await api.call(gus, 'POST', '/creators/me/trybe', { link: `Probe${i}00` })).status).toBe(404);
  const limited = await api.call(gus, 'POST', '/creators/me/trybe', { link: 'Probe999' });
  expect(limited.status).toBe(429);
  expect(limited.body).toMatchObject({ code: 'TOO_MANY_TRIES' });
});

it('refuses Trybe’s share page, which cannot be resolved, without counting a try (LP-349)', async () => {
  await setup();
  const hal = await applicant('hal', { name: 'Hal', handles: { tiktok: 'hal' } });
  const page = await api.call<{ code: string; message: string }>(hal, 'POST', '/creators/me/trybe', { link: 'https://jointrybe.com/s/cmxj7q18000040wi0jlu4d9rm' });
  expect(page.status).toBe(400);
  expect(page.body).toMatchObject({ code: 'TRYBE_PAGE_LINK', message: 'That’s Trybe’s page for your video; we can’t read it. We’ll link you automatically, or contact creators@lifeportal.one.' });
  expect((await api.db.collection('creator_applications').findOne({ userId: hal.id }))?.['linkTries']).toBeUndefined();
});

it('links automatically on exactly one name or handle match, never a taken or unlinked creator, and once on approval (LP-349)', async () => {
  const owner = await setup();
  const kim = await applicant('kim', { name: 'Kim Moves', handles: { tiktok: 'kim' } });
  expect((await api.call<MyCreatorApplication>(kim, 'GET', '/creators/me')).body.trybeLink).toBe('linked');
  expect(await row(owner, kim.id)).toMatchObject({ trybeCreatorId: KIM.id, trybeSelfLink: { kind: 'auto', creatorName: 'Kim Moves', reason: 'name' } });

  // A handle: Trybe's TikTok equals the applicant's.
  const leo = await applicant('leo', { name: 'Leo', handles: { tiktok: '@Leo.Lifts' } });
  expect((await api.call<MyCreatorApplication>(leo, 'GET', '/creators/me')).body.trybeLink).toBe('linked');
  expect((await row(owner, leo.id))?.trybeSelfLink).toMatchObject({ kind: 'auto', reason: 'tiktok' });

  // Two matches: nothing. A taken creator: nothing.
  const max = await applicant('max', { name: 'Max Power', handles: { tiktok: 'max' } });
  expect((await api.call<MyCreatorApplication>(max, 'GET', '/creators/me')).body.trybeLink).toBe('none');
  const kim2 = await applicant('kim2', { name: 'Kim  Moves!', handles: { tiktok: 'kim2' } });
  expect((await api.call<MyCreatorApplication>(kim2, 'GET', '/creators/me')).body.trybeLink).toBe('none');

  // Unlinked by the developer: not linked to that creator again.
  expect((await api.call(owner, 'PUT', `/creators/admin/${kim.id}/trybe`, { trybeCreatorId: null })).status).toBe(200);
  expect((await api.call<MyCreatorApplication>(kim, 'GET', '/creators/me')).body.trybeLink).toBe('none');
  expect((await api.call(owner, 'POST', `/creators/admin/${kim.id}/approve`, {})).status).toBe(200);
  expect((await row(owner, kim.id))?.trybeCreatorId).toBeUndefined();
  // The developer can still link it by hand.
  expect((await api.call(owner, 'PUT', `/creators/admin/${kim.id}/trybe`, { trybeCreatorId: KIM.id })).status).toBe(200);
  expect((await row(owner, kim.id))?.trybeSelfLink).toBeUndefined();

  // Once on approval: Oscar joins Trybe after applying.
  const oscar = await applicant('oscar', { name: 'Oscar Rides', handles: { instagram: 'oscar' } });
  expect((await api.call<MyCreatorApplication>(oscar, 'GET', '/creators/me')).body.trybeLink).toBe('none');
  listed.push(OSCAR);
  const approved = await api.call<MyCreatorApplication>(owner, 'POST', `/creators/admin/${oscar.id}/approve`, {});
  expect(approved.body).toMatchObject({ status: 'approved', trybeLink: 'linked' });
  expect((await row(owner, oscar.id))?.trybeCreatorId).toBe(OSCAR.id);
});
