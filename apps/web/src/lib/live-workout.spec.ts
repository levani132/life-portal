import { liveWorkoutState } from './live-workout';

const session = { id: 's1', startedAt: '2026-12-03T10:00:00.000Z', lastSetAt: '2026-12-03T10:20:00.000Z', plan: { planId: 'p', planWorkoutId: 'w', planName: 'PPL', workoutName: 'Push day' } };
const at = (iso: string) => Date.parse(iso);

it('shows the workout, the exercise and set, and when the rest ends', () => {
  expect(
    liveWorkoutState({ session, current: { name: 'Bench press', done: 2, goal: 4 }, restSeconds: 90, rest: { skipped: false, addSeconds: 30 }, canLogSet: true, now: at('2026-12-03T10:20:30Z') }),
  ).toEqual({
    sessionId: 's1',
    title: 'Push day',
    startedAt: '2026-12-03T10:00:00.000Z',
    exercise: 'Bench press',
    setLabel: 'Set 3 of 4',
    restEndsAt: '2026-12-03T10:22:00.000Z',
    restStartedAt: '2026-12-03T10:20:00.000Z',
    canLogSet: true,
  });
});

it('drops the rest once it is over, skipped or absent, and the exercise once everything is done', () => {
  const after = liveWorkoutState({ session, restSeconds: 90, rest: { skipped: false, addSeconds: 0 }, canLogSet: false, now: at('2026-12-03T10:25:00Z') });
  expect(after.restEndsAt).toBeUndefined();
  expect(after.exercise).toBeUndefined();
  expect(liveWorkoutState({ session, restSeconds: 90, rest: { skipped: true, addSeconds: 0 }, canLogSet: false, now: at('2026-12-03T10:20:10Z') }).restEndsAt).toBeUndefined();
  expect(liveWorkoutState({ session: { ...session, plan: undefined }, restSeconds: 0, rest: { skipped: false, addSeconds: 0 }, canLogSet: false, now: at('2026-12-03T10:20:10Z') }).title).toBe('Workout');
});

it('leaves pauses out of the lock screen clock, and stands it still while paused', () => {
  const base = { ...session, startedAt: '2026-12-03T10:00:00.000Z', lastSetAt: undefined };
  const resumed = liveWorkoutState({ session: { ...base, pauses: [{ at: '2026-12-03T10:10:00.000Z', until: '2026-12-03T10:15:00.000Z' }] }, restSeconds: 0, rest: { skipped: false, addSeconds: 0 }, canLogSet: false, now: at('2026-12-03T10:30:00Z') });
  expect(resumed.startedAt).toBe('2026-12-03T10:05:00.000Z');
  expect(resumed.paused).toBeUndefined();
  const paused = liveWorkoutState({ session: { ...base, pauses: [{ at: '2026-12-03T10:20:00.000Z' }] }, restSeconds: 90, rest: { skipped: false, addSeconds: 0 }, canLogSet: true, now: at('2026-12-03T10:25:00Z') });
  expect(paused).toMatchObject({ paused: true, elapsedSeconds: 20 * 60 });
  expect(paused.restEndsAt).toBeUndefined();
});
