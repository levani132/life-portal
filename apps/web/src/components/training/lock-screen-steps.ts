import type { SessionDetail, SessionExercise, WeightUnit, WorkoutSet } from '@life-portal/shared-types';
import { describeSet } from '../../lib/training';
import { newObjectId } from '../../lib/offline/planned-row-id';
import { sessionFocus, setGoal } from '../../lib/training-workout';
import type { LiveWorkoutStep } from '../../lib/live-workout';
import { nextPlannedSet } from './set-table';

/** How many sets the lock screen can log in a row before the app has to be opened. */
export const LOCK_SCREEN_STEPS = 12;

export function setLabel(exercise: Pick<SessionExercise, 'sets'> & Parameters<typeof setGoal>[0]): string {
  const goal = setGoal(exercise);
  const done = exercise.sets.length;
  return goal > 0 ? `Set ${Math.min(done + 1, goal)} of ${goal}` : `Set ${done + 1}`;
}

/**
 * LP-135/136: the sets the lock screen's Set done logs, one press each, worked out ahead because
 * the page is asleep while the phone is locked. Each is the next set as planned
 * (`nextPlannedSet`), and what the lock screen shows after it: the next exercise and set, and the
 * rest it starts. Pure: `ids` gives each future set its ids, kept stable between renders.
 */
export function lockScreenSteps(
  session: SessionDetail,
  defaultRestSeconds: number,
  ids: (exerciseId: string, position: number) => { id: string; requestId: string },
  limit = LOCK_SCREEN_STEPS,
  unit: WeightUnit = 'kg',
): LiveWorkoutStep[] {
  const steps: LiveWorkoutStep[] = [];
  let sim = session;
  for (let i = 0; i < limit; i += 1) {
    const current = sessionFocus(sim, [], defaultRestSeconds).current;
    if (!current) break;
    const value = nextPlannedSet(current, unit);
    if (!value) break;
    const { id, requestId } = ids(current.id, current.sets.length);
    // Only the order matters here: each pretend set is a second after the one before.
    const loggedAt = new Date(Date.parse(sim.lastSetAt ?? sim.startedAt) + 1000).toISOString();
    const set = { ...value, id, workoutExerciseId: current.id, exerciseId: current.exerciseId, order: current.sets.length, loggedAt } as WorkoutSet;
    sim = {
      ...sim,
      lastSetAt: loggedAt,
      exercises: sim.exercises.map((exercise) => (exercise.id === current.id ? { ...exercise, sets: [...exercise.sets, set] } : exercise)),
    };
    const after = sessionFocus(sim, [], defaultRestSeconds);
    const following = after.current ? nextPlannedSet(after.current, unit) : undefined;
    steps.push({
      workoutExerciseId: current.id,
      measure: current.snapshot.measure,
      body: { requestId, id, ...value },
      after: {
        ...(after.current ? { exercise: after.current.snapshot.name, setLabel: setLabel(after.current) } : {}),
        ...(after.current && following ? { setDetail: describeSet(following, after.current.snapshot.measure, unit) } : {}),
        restSeconds: after.restSeconds,
      },
    });
  }
  return steps;
}

const chosen = new Map<string, { id: string; requestId: string }>();

/** Ids for a set not logged yet, the same every time they are asked for on this page. */
export function stepIds(sessionId: string) {
  return (exerciseId: string, position: number) => {
    const key = `${sessionId}:${exerciseId}:${position}`;
    let ids = chosen.get(key);
    if (!ids) {
      ids = { id: newObjectId(), requestId: crypto.randomUUID() };
      chosen.set(key, ids);
    }
    return ids;
  };
}
