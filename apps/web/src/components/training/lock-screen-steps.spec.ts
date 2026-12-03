import type { SessionDetail, SessionExercise } from '@life-portal/shared-types';
import { lockScreenSteps } from './lock-screen-steps';

const exercise = (id: string, name: string, planned: number): SessionExercise =>
  ({
    id,
    sessionId: 'w1',
    exerciseId: `x-${id}`,
    snapshot: { name, measure: 'weight_reps' },
    sets: [],
    planned: { planExerciseId: `p${id}`, targets: Array.from({ length: planned }, () => ({ type: 'working', reps: 5, weightGrams: 60_000 })) },
    skipped: false,
  }) as unknown as SessionExercise;

const session = {
  id: 'w1',
  status: 'open',
  startedAt: '2026-12-03T10:00:00.000Z',
  exercises: [exercise('bench', 'Bench press', 2), exercise('squat', 'Squat', 1)],
} as unknown as SessionDetail;

let n = 0;
const ids = () => ({ id: `id${++n}`, requestId: `r${n}` });

it('works out each Set done ahead: the set as planned, then what comes next and its rest', () => {
  const steps = lockScreenSteps(session, 90, ids);
  expect(steps.map((step) => step.workoutExerciseId)).toEqual(['bench', 'bench', 'squat']);
  expect(steps[0].body).toMatchObject({ reps: 5, weightGrams: 60_000, type: 'working' });
  expect(steps[0].after).toEqual({ exercise: 'Bench press', setLabel: 'Set 2 of 2', restSeconds: 90 });
  expect(steps[1].after).toMatchObject({ exercise: 'Squat', setLabel: 'Set 1 of 1' });
  // After the last planned set nothing is left to log: the lock screen shows no exercise.
  expect(steps[2].after.exercise).toBeUndefined();
  expect(new Set(steps.map((step) => step.body.id)).size).toBe(3);
});

it('stops at the limit, and at nothing to log', () => {
  expect(lockScreenSteps(session, 90, ids, 1)).toHaveLength(1);
  expect(lockScreenSteps({ ...session, exercises: [] }, 90, ids)).toEqual([]);
});
