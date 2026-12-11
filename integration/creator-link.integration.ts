/**
 * LP-344: a creator links their own application to their Trybe creator by pasting a video's link.
 * It links right away; the developer sees whether the name matched and can unlink. One Trybe
 * creator is never linked to two applications this way; attempts are limited per day. Trybe's
 * Brand API is stubbed.
 */
import type { CreatorReview, MyCreatorApplication, MyCreatorStats } from '@life-portal/shared-types';
import { CREATOR_SELF_LINK_PER_DAY } from '@life-portal/shared-types';
import { CONFIG } from '../apps/api/src/config/configuration';
import { TrybeBrandClient } from '../apps/api/src/creators/trybe-brand';
import { startApi, type TestApi } from './harness';

const ANA = { id: 'creator_0f8fad5b-d9cb-469f-a165-70867728950e', name: 'Ana Eats' };
const BEN = { id: 'creator_7c9e6679-7425-40de-944b-e07fc1f90ae7', name: 'Benjamin Lifts' };
const HAN = { id: 'creator_3d1a5b2c-2222-4b3c-9d4e-0123456789ab', name: 'Hanna Moves' };
const IDA = { id: 'creator_4e2b6c3d-3333-4c4d-8e5f-0123456789ab', name: 'Ida' };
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
            // LP-345: by Trybe's own submission id too; the last one has no code yet.
            submissions: { cmxhanna0000000000000001: { code: 'HanVid01', creator: HAN }, cmxhanna0000000000000002: { creator: IDA } },
          },
        };
  trybe.creators = async () => ({ ok: true, body: [{ ...ANA }, { ...BEN, handles: ['@ben.lifts'] }, CAT] });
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
  expect(await row(owner, ana.id)).toMatchObject({ trybeCreatorId: ANA.id, trybeSelfLink: { creatorName: 'Ana Eats', code: 'AnaVid01', nameMatches: true } });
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
  expect((await row(owner, dan.id))?.trybeSelfLink).toMatchObject({ creatorName: 'Cat', nameMatches: false });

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
  expect((await row(owner, ben.id))?.trybeSelfLink?.nameMatches).toBe(true);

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

it('links by the submission link Trybe’s Share or Copy button gives (LP-345)', async () => {
  const owner = await setup();
  const hanna = await applicant('hanna', { name: 'Hanna', handles: { instagram: 'hanna.moves' } });
  const unknown = await api.call(hanna, 'POST', '/creators/me/trybe', { link: 'https://jointrybe.com/s/cmxunknown00000000000000' });
  expect(unknown.status).toBe(404);
  expect(unknown.body).toMatchObject({ code: 'UNKNOWN_CODE', message: 'Trybe hasn’t approved this video yet. Try again once it has.' });
  const linked = await api.call<MyCreatorApplication>(hanna, 'POST', '/creators/me/trybe', { link: 'https://www.jointrybe.com/s/cmxhanna0000000000000001' });
  expect(linked.status).toBe(200);
  expect(linked.body.trybeLink).toBe('linked');
  expect(await row(owner, hanna.id)).toMatchObject({ trybeCreatorId: HAN.id, trybeSelfLink: { creatorName: 'Hanna Moves', code: 'HanVid01', submissionId: 'cmxhanna0000000000000001', nameMatches: true } });

  // A submission with no code yet still names its creator.
  const ida = await applicant('ida', { name: 'Ida', handles: { tiktok: 'ida_lifts' } });
  expect((await api.call<MyCreatorApplication>(ida, 'POST', '/creators/me/trybe', { link: 'jointrybe.com/s/cmxhanna0000000000000002' })).body.trybeLink).toBe('linked');
  const idaRow = await row(owner, ida.id);
  expect(idaRow).toMatchObject({ trybeCreatorId: IDA.id, trybeSelfLink: { submissionId: 'cmxhanna0000000000000002', nameMatches: false } });
  expect(idaRow?.trybeSelfLink).not.toHaveProperty('code');
  // The same Trybe creator by another of its links: refused for someone else.
  const jo = await applicant('jo', { name: 'Jo', handles: { tiktok: 'jo' } });
  expect((await api.call(jo, 'POST', '/creators/me/trybe', { link: 'https://jointrybe.com/s/cmxhanna0000000000000001' })).body).toMatchObject({ code: 'TRYBE_TAKEN' });
});

