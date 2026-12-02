/**
 * LP-116: a workout's photo, through the real API and Mongo with storage stubbed. Kept privately,
 * shown as signed links (small in the list, both in the detail), replaced cleanly, and gone with
 * the workout. Nobody else's workout can take one.
 */
import { randomUUID } from 'node:crypto';
import type { SessionDetail, SessionPage, WorkoutPhoto } from '@life-portal/shared-types';
import { StorageService } from '../apps/api/src/storage/storage.module';
import { startApi, type TestApi } from './harness';

let api: TestApi;
const files = new Map<string, Uint8Array>();

beforeAll(async () => {
  api = await startApi();
  const storage = api.app.get(StorageService);
  Object.defineProperty(storage, 'configured', { get: () => true, configurable: true });
  storage.write = async (key, _type, bytes) => {
    files.set(key, bytes);
  };
  storage.delete = async (key) => files.delete(key) || true;
  storage.presignGet = async (key) => `https://files.test/${key}?signed`;
});
afterAll(() => api?.close());

function jpeg(width = 640, height = 480): string {
  const sof = [0xff, 0xc0, 0x00, 0x0b, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, 0x01, 0x01, 0x11, 0x00];
  return Buffer.from([0xff, 0xd8, ...sof, 0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0x00, 0xff, 0xd9]).toString('base64');
}

async function finishedWorkout(who: Awaited<ReturnType<TestApi['account']>>) {
  const exercise = await api.call<{ id: string }>(who, 'POST', '/training/exercises', { name: `Press ${randomUUID().slice(0, 4)}`, primaryMuscles: ['chest'], equipmentType: 'barbell', measure: 'weight_reps' });
  const session = await api.call<{ id: string }>(who, 'POST', '/training/sessions', { requestId: randomUUID(), day: '2026-12-02' });
  const added = await api.call<{ id: string }>(who, 'POST', `/training/sessions/${session.body.id}/exercises`, { requestId: randomUUID(), exerciseId: exercise.body.id });
  await api.call(who, 'POST', `/training/sessions/${session.body.id}/exercises/${added.body.id}/sets`, { requestId: randomUUID(), reps: 8, weightGrams: 60_000 });
  await api.call(who, 'POST', `/training/sessions/${session.body.id}/finish`, { endedAt: new Date().toISOString() });
  return session.body.id;
}

it('keeps a workout photo privately, shows signed links, replaces it and deletes it with the workout', async () => {
  const me = await api.account();
  const id = await finishedWorkout(me);

  expect((await api.call(me, 'PUT', `/training/sessions/${id}/photo`, { photo: 'not a photo' })).status).toBe(400);
  const put = await api.call<WorkoutPhoto>(me, 'PUT', `/training/sessions/${id}/photo`, { photo: jpeg(1600, 1200), thumb: jpeg(400, 300) });
  expect(put.status).toBe(200);
  expect(put.body).toMatchObject({ width: 1600, height: 1200, thumbUrl: expect.stringContaining(`training/${me.id}/${id}-`), photoUrl: expect.stringMatching(/\.jpg\?signed$/) });
  expect([...files.keys()].filter((key) => key.startsWith(`training/${me.id}/`))).toHaveLength(2);

  // The list carries the small copy only; the detail both.
  const list = (await api.call<SessionPage>(me, 'GET', '/training/sessions')).body.sessions.find((session) => session.id === id)!;
  expect(list.photo).toMatchObject({ thumbUrl: expect.stringContaining('-t.jpg') });
  expect(list.photo).not.toHaveProperty('photoUrl');
  const detail = (await api.call<SessionDetail>(me, 'GET', `/training/sessions/${id}`)).body;
  expect(detail.photo).toMatchObject({ thumbUrl: expect.any(String), photoUrl: expect.any(String) });

  // Replacing leaves only the new files.
  await api.call(me, 'PUT', `/training/sessions/${id}/photo`, { photo: jpeg(800, 600) });
  const kept = [...files.keys()].filter((key) => key.startsWith(`training/${me.id}/`));
  expect(kept).toHaveLength(1);
  expect((await api.call<SessionDetail>(me, 'GET', `/training/sessions/${id}`)).body.photo).toMatchObject({ width: 800, height: 600 });

  // Someone else cannot put or remove one.
  const other = await api.account();
  expect((await api.call(other, 'PUT', `/training/sessions/${id}/photo`, { photo: jpeg() })).status).toBe(404);
  expect((await api.call(other, 'DELETE', `/training/sessions/${id}/photo`)).status).toBe(404);

  // Deleting the workout deletes its photo.
  await api.call(me, 'DELETE', `/training/sessions/${id}`);
  expect([...files.keys()].filter((key) => key.startsWith(`training/${me.id}/`))).toHaveLength(0);
});

it('removes a photo on its own', async () => {
  const me = await api.account();
  const id = await finishedWorkout(me);
  await api.call(me, 'PUT', `/training/sessions/${id}/photo`, { photo: jpeg(), thumb: jpeg(200, 150) });
  expect((await api.call(me, 'DELETE', `/training/sessions/${id}/photo`)).status).toBe(204);
  expect((await api.call<SessionDetail>(me, 'GET', `/training/sessions/${id}`)).body.photo).toBeUndefined();
  expect([...files.keys()].filter((key) => key.startsWith(`training/${me.id}/`))).toHaveLength(0);
});

it('never puts a workout photo on the portal, even with workouts shared', async () => {
  const { TrainingPortalService } = await import('../apps/api/src/training/portal.service');
  const me = await api.account();
  const id = await finishedWorkout(me);
  await api.call(me, 'PUT', `/training/sessions/${id}/photo`, { photo: jpeg(), thumb: jpeg(200, 150) });
  expect((await api.call(me, 'PUT', '/training/profile', { shareWorkouts: true })).status).toBeLessThan(300);
  const portal = await api.app.get(TrainingPortalService).portal(me.id, '2026-12-02');
  expect(portal?.workouts?.recent).toHaveLength(1);
  expect(JSON.stringify(portal)).not.toContain('training/');
  expect(portal?.workouts?.recent[0]).not.toHaveProperty('photo');
});
