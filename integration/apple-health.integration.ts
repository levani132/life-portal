/**
 * LP-132: Apple Health read by the iPhone app, through the real API and Mongo. Hours sent twice
 * are stored once; Health weights fill only days without a weigh-in of the person's own, and an
 * edit in the app makes the day the person's; disconnecting deletes the imports.
 */
import type { WeighIn } from '@life-portal/shared-types';
import { startApi, type TestApi } from './harness';

let api: TestApi;
beforeAll(async () => {
  api = await startApi();
});
afterAll(() => api?.close());

const day = (offset: number) => new Date(Date.now() - offset * 86_400_000).toISOString().slice(0, 10);
const hour = (iso: string, value: number) => ({ type: 'steps', start: iso, end: new Date(Date.parse(iso) + 3_600_000).toISOString(), value });

it('stores hours once however often they are sent, and only for the person who sent them', async () => {
  const ana = await api.account('ana');
  const beka = await api.account('beka');
  const at = new Date(Date.now() - 3 * 3_600_000);
  at.setUTCMinutes(0, 0, 0);
  const body = { hours: [hour(at.toISOString(), 1000)] };
  expect((await api.call(ana, 'POST', '/nutrition/health/native', body)).status).toBe(201);
  // The same hour again, now bigger (the hour went on): replaced, not added.
  expect((await api.call(ana, 'POST', '/nutrition/health/native', { hours: [hour(at.toISOString(), 1500)] })).status).toBe(201);
  const status = await api.call<{ paired: boolean; lastSync?: string }>(ana, 'GET', '/nutrition/health');
  expect(status.body).toMatchObject({ paired: true, lastSync: expect.any(String) });
  const stored = await api.db.collection('nutrition_health_days').find({ userId: ana.id }).toArray();
  const samples = stored.flatMap((row) => row['samples'] as { value: number }[]);
  expect(samples.map((sample) => sample.value)).toEqual([1500]);
  expect((await api.call<{ paired: boolean }>(beka, 'GET', '/nutrition/health')).body.paired).toBe(false);
});

it("fills days with Health weights, never over the person's own, and an edit makes a day theirs", async () => {
  const ana = await api.account('ana');
  // A weigh-in typed in the app.
  await api.call(ana, 'PUT', '/nutrition/weigh-ins', { day: day(2), weightGrams: 80_000 });
  await api.call(ana, 'POST', '/nutrition/health/native', {
    hours: [],
    weights: [
      { day: day(2), weightGrams: 79_000 },
      { day: day(1), weightGrams: 79_500 },
    ],
  });
  let rows = (await api.call<WeighIn[]>(ana, 'GET', '/nutrition/weigh-ins')).body;
  expect(rows.map(({ day: d, weightGrams, source }) => ({ d, weightGrams, source }))).toEqual([
    { d: day(2), weightGrams: 80_000, source: undefined },
    { d: day(1), weightGrams: 79_500, source: 'appleHealth' },
  ]);

  // Health's own day follows a later reading; the person's edit then makes it theirs.
  await api.call(ana, 'POST', '/nutrition/health/native', { hours: [], weights: [{ day: day(1), weightGrams: 79_200 }] });
  rows = (await api.call<WeighIn[]>(ana, 'GET', '/nutrition/weigh-ins')).body;
  expect(rows.find((row) => row.day === day(1))).toMatchObject({ weightGrams: 79_200, source: 'appleHealth' });
  await api.call(ana, 'PUT', '/nutrition/weigh-ins', { day: day(1), weightGrams: 79_900 });
  await api.call(ana, 'POST', '/nutrition/health/native', { hours: [], weights: [{ day: day(1), weightGrams: 78_000 }] });
  rows = (await api.call<WeighIn[]>(ana, 'GET', '/nutrition/weigh-ins')).body;
  expect(rows.find((row) => row.day === day(1))).toMatchObject({ weightGrams: 79_900 });
  expect(rows.find((row) => row.day === day(1))?.source).toBeUndefined();
});

it('disconnecting deletes the imported samples, and keeps weigh-ins', async () => {
  const ana = await api.account('ana');
  const at = new Date(Date.now() - 2 * 3_600_000);
  at.setUTCMinutes(0, 0, 0);
  await api.call(ana, 'POST', '/nutrition/health/native', { hours: [hour(at.toISOString(), 300)], weights: [{ day: day(0), weightGrams: 70_000 }] });
  expect((await api.call(ana, 'DELETE', '/nutrition/health')).status).toBe(200);
  expect(await api.db.collection('nutrition_health_days').countDocuments({ userId: ana.id })).toBe(0);
  expect((await api.call<WeighIn[]>(ana, 'GET', '/nutrition/weigh-ins')).body).toHaveLength(1);
});

it('takes background weigh-ins with a device key, for that account only, until Disconnect', async () => {
  const ana = await api.account('ana');
  const { key } = (await api.call<{ key: string }>(ana, 'POST', '/nutrition/health/device-key')).body;
  const send = (headers: Record<string, string>) =>
    fetch(`${api.url}/nutrition/health/device-upload`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ hours: [], weights: [{ day: day(0), weightGrams: 72_300 }] }),
    });
  expect((await send({ 'x-health-key': 'not-a-real-key-not-a-real-key' })).status).toBe(401);
  expect((await send({})).status).toBe(401);
  const sent = await send({ 'x-health-key': key });
  expect(sent.status).toBe(201);
  expect(await sent.json()).toMatchObject({ weighIns: 1 });
  expect((await api.call<WeighIn[]>(ana, 'GET', '/nutrition/weigh-ins')).body).toEqual([
    expect.objectContaining({ day: day(0), weightGrams: 72_300, source: 'appleHealth' }),
  ]);
  // The key is not a session: it opens nothing else.
  const other = await fetch(`${api.url}/nutrition/weigh-ins`, { headers: { 'x-health-key': key } });
  expect(other.status).toBe(401);
  await api.call(ana, 'DELETE', '/nutrition/health');
  expect((await send({ 'x-health-key': key })).status).toBe(401);
});

it("can take back the weigh-ins Health brought in (connected on someone else's phone), never the person's own", async () => {
  const ana = await api.account('ana');
  await api.call(ana, 'PUT', '/nutrition/weigh-ins', { day: day(3), weightGrams: 60_000 });
  await api.call(ana, 'POST', '/nutrition/health/native', { hours: [], weights: [{ day: day(2), weightGrams: 95_000 }, { day: day(1), weightGrams: 95_500 }] });
  expect((await api.call<WeighIn[]>(ana, 'GET', '/nutrition/weigh-ins')).body).toHaveLength(3);
  const answer = await api.call<{ removedWeighIns: number }>(ana, 'DELETE', '/nutrition/health?weighIns=imported');
  expect(answer.body.removedWeighIns).toBe(2);
  expect((await api.call<WeighIn[]>(ana, 'GET', '/nutrition/weigh-ins')).body).toEqual([expect.objectContaining({ day: day(3), weightGrams: 60_000 })]);
});

it('labels what an Android phone sends as Health Connect (LP-133)', async () => {
  const ana = await api.account('ana');
  const at = new Date(Date.now() - 2 * 3_600_000);
  at.setUTCMinutes(0, 0, 0);
  await api.call(ana, 'POST', '/nutrition/health/native', { provider: 'healthConnect', hours: [hour(at.toISOString(), 800)], weights: [{ day: day(0), weightGrams: 64_000 }] });
  const stored = await api.db.collection('nutrition_health_days').find({ userId: ana.id }).toArray();
  expect(stored.flatMap((row) => row['samples'] as { source: string }[]).map((sample) => sample.source)).toEqual(['Health Connect']);
  expect((await api.call<WeighIn[]>(ana, 'GET', '/nutrition/weigh-ins')).body).toEqual([expect.objectContaining({ source: 'healthConnect' })]);
  // Removing imported weigh-ins covers both stores.
  expect((await api.call<{ removedWeighIns: number }>(ana, 'DELETE', '/nutrition/health?weighIns=imported')).body.removedWeighIns).toBe(1);
});
