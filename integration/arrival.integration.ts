/**
 * Spec 059 (FR-005): where a new account came from is kept once, cleaned, and only just after it
 * was made; the visit counter counts campaigns.
 */
import { startApi, type TestApi } from './harness';

let api: TestApi;
beforeAll(async () => {
  api = await startApi();
});
afterAll(() => api?.close());

describe('arrival', () => {
  it('is kept once for a new account, in a safe short form', async () => {
    const ana = await api.account('ana');
    expect((await api.call(ana, 'POST', '/auth/arrival', { group: 'paid', source: 'Meta', medium: 'cpc', campaign: 'NZ Hook A!' })).status).toBe(204);
    expect((await api.call(ana, 'POST', '/auth/arrival', { group: 'search' })).status).toBe(204);
    const row = await api.db.collection('users').findOne({ email: ana.email });
    expect(row?.['arrival']).toEqual({ group: 'paid', source: 'meta', medium: 'cpc', campaign: 'nz-hook-a' });
  });

  it('is ignored for an account made long ago', async () => {
    const ben = await api.account('ben');
    await api.db.collection('users').updateOne({ email: ben.email }, { $set: { createdAt: new Date(Date.now() - 3600_000) } });
    await api.call(ben, 'POST', '/auth/arrival', { group: 'social' });
    expect((await api.db.collection('users').findOne({ email: ben.email }))?.['arrival']).toBeUndefined();
  });

  it('counts a campaign on the first page of a visit', async () => {
    await api.call(null, 'POST', '/public/visit', { page: 'home', landing: true, source: 'tiktok', medium: 'paid_social', campaign: 'hook-b' }, { 'user-agent': 'Mozilla/5.0 (iPhone)' });
    await new Promise((resolve) => setTimeout(resolve, 200));
    const rows = await api.db.collection('site_counts_daily').find({ metric: { $in: ['campaign', 'source'] } }).toArray();
    expect(rows.map((row) => `${row['metric']}:${row['key']}`).sort()).toEqual(['campaign:tiktok|hook-b', 'source:paid']);
  });
});
