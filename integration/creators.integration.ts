/**
 * LP-279 (spec 063): apply on /creators, the developer approves (creator Plus on), then revokes
 * (Plus off). Without TRYBE_BRAND_API_KEY the Trybe figures say why they are unavailable.
 */
import type { CreatorPerformance, CreatorReview, MyCreatorApplication, MyPlan, TrybeCreatorList } from '@life-portal/shared-types';
import { CONFIG } from '../apps/api/src/config/configuration';
import { startApi, type TestApi } from './harness';

let api: TestApi;
beforeAll(async () => {
  api = await startApi();
});
afterAll(() => api?.close());

describe('creator program', () => {
  it('applies, is approved into Plus, and revoked out of it', async () => {
    const owner = await api.account('owner');
    const config = api.app.get<{ developerUserId?: string; trybeBrandApiKey?: string }>(CONFIG);
    config.developerUserId = owner.id;
    config.trybeBrandApiKey = undefined;
    const ana = await api.account('ana');
    const today = new Date().toISOString().slice(0, 10);

    expect((await api.call<MyCreatorApplication>(ana, 'GET', '/creators/me')).body).toEqual({ status: 'none' });
    expect((await api.call(ana, 'POST', '/creators/me', { name: 'Ana', handles: {}, trybeName: 'ana@example.com' })).status).toBe(400);
    const applied = await api.call<MyCreatorApplication>(ana, 'POST', '/creators/me', { name: 'Ana K', handles: { tiktok: '@ana.eats' }, trybeName: 'ana@example.com' });
    expect(applied.status).toBe(200);
    expect(applied.body).toMatchObject({ status: 'pending', handles: { tiktok: 'ana.eats' } });
    expect((await api.call(ana, 'POST', '/creators/me', { name: 'Ana K', handles: { tiktok: 'x' }, trybeName: 'ana' })).status).toBe(409);
    // Applying gives nothing.
    expect((await api.call<MyPlan>(ana, 'GET', `/ai/plan?today=${today}`)).body.tier).not.toBe('plus');

    expect((await api.call(ana, 'GET', '/creators/admin')).status).toBe(403);
    expect((await api.call(ana, 'POST', `/creators/admin/${ana.id}/approve`, {})).status).toBe(403);
    const list = await api.call<CreatorReview[]>(owner, 'GET', '/creators/admin');
    expect(list.body.find((row) => row.userId === ana.id)).toMatchObject({ status: 'pending', name: 'Ana K', trybeName: 'ana@example.com' });

    expect((await api.call(owner, 'POST', `/creators/admin/${ana.id}/approve`, {})).status).toBe(200);
    expect((await api.call<MyPlan>(ana, 'GET', `/ai/plan?today=${today}`)).body).toMatchObject({ tier: 'plus', source: 'creator' });
    expect((await api.call<CreatorReview[]>(owner, 'GET', '/creators/admin')).body.find((row) => row.userId === ana.id)?.plus).toMatchObject({ active: true });

    // Trybe: not linked, then linked but no key.
    expect((await api.call<CreatorPerformance>(owner, 'GET', `/creators/admin/${ana.id}/trybe`)).body).toEqual({ unavailable: 'not_linked' });
    expect((await api.call<TrybeCreatorList>(owner, 'GET', '/creators/admin/trybe-creators')).body).toEqual({ creators: [], unavailable: 'key_missing' });
    expect((await api.call(owner, 'PUT', `/creators/admin/${ana.id}/trybe`, { trybeCreatorId: 'not-an-id' })).status).toBe(400);
    expect((await api.call(owner, 'PUT', `/creators/admin/${ana.id}/trybe`, { trybeCreatorId: 'creator_0f8fad5b-d9cb-469f-a165-70867728950e' })).status).toBe(200);
    expect((await api.call<CreatorPerformance>(owner, 'GET', `/creators/admin/${ana.id}/trybe`)).body).toEqual({ unavailable: 'key_missing' });

    const revoked = await api.call<MyCreatorApplication>(owner, 'POST', `/creators/admin/${ana.id}/revoke`, { reason: 'The program ended.' });
    expect(revoked.status).toBe(200);
    expect((await api.call<MyPlan>(ana, 'GET', `/ai/plan?today=${today}`)).body.tier).not.toBe('plus');
    expect((await api.call<MyCreatorApplication>(ana, 'GET', '/creators/me')).body).toMatchObject({ status: 'revoked', reason: 'The program ended.' });
  });

  it('declines with a reason the applicant sees', async () => {
    const owner = await api.account('owner2');
    api.app.get<{ developerUserId?: string }>(CONFIG).developerUserId = owner.id;
    const ben = await api.account('ben');
    // LP-294: the Trybe name is optional.
    const benApplied = await api.call<MyCreatorApplication>(ben, 'POST', '/creators/me', { name: 'Ben', handles: { youtube: 'benlifts' } });
    expect(benApplied.status).toBe(200);
    expect(benApplied.body).not.toHaveProperty('trybeName');
    expect((await api.call(owner, 'POST', `/creators/admin/${ben.id}/decline`, { reason: 'Not a fit for now.' })).status).toBe(200);
    expect((await api.call<MyCreatorApplication>(ben, 'GET', '/creators/me')).body).toMatchObject({ status: 'declined', reason: 'Not a fit for now.' });
    expect((await api.call(owner, 'POST', `/creators/admin/${ben.id}/approve`, {})).status).toBe(409);
  });
});
