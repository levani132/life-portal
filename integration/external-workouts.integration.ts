/**
 * LP-153: other apps' workouts from Apple Health, through the real API and Mongo. A sync is
 * idempotent and applies Health's deletions; one that overlaps our own workout is not counted
 * again; they are the person's alone; disconnecting removes them.
 */
import { randomUUID } from 'node:crypto';
import type { ExternalWorkout, TrainingSummary } from '@life-portal/shared-types';
import { startApi, type TestApi } from './harness';

let api: TestApi;
beforeAll(async () => {
  api = await startApi();
});
afterAll(() => api?.close());

const today = new Date().toISOString().slice(0, 10);
const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
const run = (healthId: string, startAgo: number, endAgo: number) => ({
  healthId,
  activity: 'run',
  sourceName: 'Apple Watch',
  startedAt: at(startAgo),
  endedAt: at(endAgo),
  day: today,
  durationSeconds: (startAgo - endAgo) * 60,
  energyKcal: 310,
  distanceMeters: 5200,
});

it('syncs idempotently, applies deletions, and stays the person’s own', async () => {
  const ana = await api.account('ana');
  const beka = await api.account('beka');
  const body = { provider: 'appleHealth', upserts: [run('hk-1', 120, 90), run('hk-2', 60, 40)], deletes: [] };
  expect((await api.call(ana, 'POST', '/training/external-workouts/sync', body)).status).toBe(201);
  expect((await api.call(ana, 'POST', '/training/external-workouts/sync', body)).status).toBe(201);
  let listed = (await api.call<ExternalWorkout[]>(ana, 'GET', `/training/external-workouts?from=${today}&to=${today}`)).body;
  expect(listed.map((row) => row.distanceMeters)).toEqual([5200, 5200]);

  await api.call(ana, 'POST', '/training/external-workouts/sync', { provider: 'appleHealth', upserts: [], deletes: ['hk-2'] });
  listed = (await api.call<ExternalWorkout[]>(ana, 'GET', `/training/external-workouts?from=${today}&to=${today}`)).body;
  expect(listed).toHaveLength(1);
  expect(listed[0]).toMatchObject({ activity: 'run', sourceName: 'Apple Watch', energyKcal: 310 });

  expect((await api.call<ExternalWorkout[]>(beka, 'GET', `/training/external-workouts?from=${today}&to=${today}`)).body).toEqual([]);

  await api.call(ana, 'DELETE', '/training/external-workouts?provider=appleHealth');
  expect((await api.call<ExternalWorkout[]>(ana, 'GET', '/training/external-workouts')).body).toEqual([]);
});

it('counts other apps beside ours this week, but not one that is the same workout as ours', async () => {
  const ana = await api.account('ana');
  // One of ours, started 50 minutes ago and still open (the Watch's Workout app running alongside).
  await api.call(ana, 'POST', '/training/sessions', { requestId: randomUUID(), day: today, startedAt: at(50) });
  // The Watch recorded that same workout (most of it), and separately a run earlier.
  const watch = { ...run('hk-same', 48, 2), activity: 'strength' };
  await api.call(ana, 'POST', '/training/external-workouts/sync', { provider: 'appleHealth', upserts: [watch, run('hk-run', 240, 200)], deletes: [] });
  const summary = (await api.call<TrainingSummary>(ana, 'GET', `/training/summary?today=${today}`)).body;
  expect(summary.workoutsThisWeek).toBe(1);
  expect(summary.otherWorkoutsThisWeek).toBe(1);
});
