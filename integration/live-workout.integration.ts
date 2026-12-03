/**
 * LP-135/136: the lock screen's Set done logs a set with a key for one open workout, through the
 * real API and Mongo. The key opens nothing else, is idempotent by requestId, and dies with the
 * workout.
 */
import { randomUUID } from 'node:crypto';
import type { ExerciseListItem, SessionDetail } from '@life-portal/shared-types';
import { startApi, type TestApi } from './harness';

let api: TestApi;
beforeAll(async () => {
  api = await startApi();
});
afterAll(() => api?.close());

it('logs a set from the lock screen with a key for that one workout', async () => {
  const ana = await api.account('ana');
  const beka = await api.account('beka');
  const today = new Date().toISOString().slice(0, 10);
  const session = await api.call<{ id: string }>(ana, 'POST', '/training/sessions', { requestId: randomUUID(), day: today });
  const [bench] = (await api.call<ExerciseListItem[]>(ana, 'GET', '/training/exercises?q=barbell%20bench%20press')).body;
  const added = await api.call<{ id: string }>(ana, 'POST', `/training/sessions/${session.body.id}/exercises`, { requestId: randomUUID(), exerciseId: bench.id });

  // Only the workout's owner gets a key.
  expect((await api.call(beka, 'POST', '/training/live-workout/key', { sessionId: session.body.id })).status).toBe(404);
  const { key } = (await api.call<{ key: string }>(ana, 'POST', '/training/live-workout/key', { sessionId: session.body.id })).body;

  const send = (headers: Record<string, string>, requestId: string) =>
    fetch(`${api.url}/training/live-workout/sets`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ workoutExerciseId: added.body.id, requestId, reps: 5, weightGrams: 60_000 }),
    });
  expect((await send({}, randomUUID())).status).toBe(401);
  expect((await send({ 'x-live-workout-key': `${key.slice(0, -2)}xx` }, randomUUID())).status).toBe(401);
  const requestId = randomUUID();
  expect((await send({ 'x-live-workout-key': key }, requestId)).status).toBe(201);
  expect((await send({ 'x-live-workout-key': key }, requestId)).status).toBe(201);
  const current = (await api.call<SessionDetail>(ana, 'GET', '/training/sessions/current')).body;
  expect(current.exercises[0].sets).toHaveLength(1);
  expect(current.exercises[0].sets[0]).toMatchObject({ reps: 5, weightGrams: 60_000 });

  // The key is not a session.
  expect((await fetch(`${api.url}/training/sessions/current`, { headers: { 'x-live-workout-key': key } })).status).toBe(401);

  // A closed workout takes no more sets.
  await api.call(ana, 'DELETE', `/training/sessions/${session.body.id}`);
  expect((await send({ 'x-live-workout-key': key }, randomUUID())).status).toBe(404);
});
