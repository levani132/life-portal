/**
 * LP-138: the phone sends queued writes while the app is closed, with a key tied to its sign-in
 * session, through the real API and Mongo. The key's token only writes Training, Food and Social,
 * never reads, never money, never as a page; signing out ends it.
 */
import { randomUUID } from 'node:crypto';
import { startApi, type TestApi } from './harness';

let api: TestApi;
beforeAll(async () => {
  api = await startApi();
});
afterAll(() => api?.close());

it('exchanges the phone key for a token that only sends queued writes, until sign-out', async () => {
  const ana = await api.account('ana');
  const { key } = (await api.call<{ key: string }>(ana, 'POST', '/sync/device-key')).body;
  const exchange = (headers: Record<string, string>) => fetch(`${api.url}/sync/token`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: '{}' });
  expect((await exchange({})).status).toBe(401);
  expect((await exchange({ 'x-sync-key': `${key}x` })).status).toBe(401);
  const answer = await exchange({ 'x-sync-key': key });
  expect(answer.status).toBe(200);
  const { accessToken } = (await answer.json()) as { accessToken: string };
  const phone = { accessToken };

  // A queued write goes through, replayed by its Idempotency-Key like any outbox write.
  const today = new Date().toISOString().slice(0, 10);
  const requestId = randomUUID();
  const started = await api.call<{ id: string }>(phone, 'POST', '/training/sessions', { requestId, day: today }, { 'Idempotency-Key': `outbox-${requestId}` });
  expect(started.status).toBe(200);
  expect((await api.call(phone, 'PUT', '/nutrition/weigh-ins', { day: today, weightGrams: 70_000 })).status).toBe(200);

  // Nothing else: no reads, no money, no settings, not as a page.
  expect((await api.call(phone, 'GET', '/training/sessions/current')).status).toBe(403);
  expect((await api.call(phone, 'POST', '/loans', { name: 'x' })).status).toBe(403);
  expect((await api.call(phone, 'PUT', '/settings', { displayCurrency: 'USD' })).status).toBe(403);
  expect((await api.call(phone, 'POST', '/sync/device-key')).status).toBe(403);

  // Signing out ends the key and the tokens it gave.
  await api.call(ana, 'POST', '/auth/logout');
  expect((await exchange({ 'x-sync-key': key })).status).toBe(401);
  expect((await api.call(phone, 'PUT', '/nutrition/weigh-ins', { day: today, weightGrams: 71_000 })).status).toBe(401);
});
