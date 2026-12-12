import { randomUUID } from 'node:crypto';
import { Types } from 'mongoose';
import { CatalogueService } from './catalogue.service';
import { FakeModel, fakeMedia } from './fake-model.testing';
import { ProgressService } from './progress.service';
import { SessionsService } from './sessions.service';
import { TrainingProfileService } from './profile.service';
import { TrainingSummaryService } from './summary.service';

const ME = 'user-me';
/** Thursday 12 Nov 2026; that week starts Monday 9 Nov. */
const TODAY = '2026-11-12';
const at = (day: string, hour: number, minute = 0) => Date.parse(`${day}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00.000Z`);

function fixture() {
  const exercises = new FakeModel();
  const sessions = new FakeModel([['userId', 'requestId'], ['userId', '?status=open']]);
  const workoutExercises = new FakeModel([['userId', 'requestId']]);
  const sets = new FakeModel([['userId', 'requestId']]);
  const media = fakeMedia();
  const catalogue = new CatalogueService(exercises as never, workoutExercises as never, sets as never, media as never);
  const nutrition = { weighInsUpTo: async () => [] };
  const progress = new ProgressService(sessions as never, workoutExercises as never, sets as never, catalogue, nutrition as never);
  const service = new SessionsService(sessions as never, workoutExercises as never, sets as never, catalogue, progress);
  const profileRows = new FakeModel();
  // The plan pick itself is `PlansService.nextUp`, tested in plans.service.spec.ts.
  const plans = { nextUp: jest.fn().mockResolvedValue(undefined) };
  const summary = new TrainingSummaryService(
    sessions as never,
    workoutExercises as never,
    sets as never,
    progress,
    new TrainingProfileService(profileRows as never),
    plans as never,
  );
  const bench = new Types.ObjectId();
  exercises.docs.push({
    _id: bench, name: 'Barbell Bench Press', searchName: 'barbell bench press', primaryMuscles: ['chest'], secondaryMuscles: [],
    equipmentType: 'barbell', measure: 'weight_reps', seedKey: 'fedb:bench', archived: false, aliases: [],
  });
  const squat = new Types.ObjectId();
  exercises.docs.push({
    _id: squat, name: 'Barbell Back Squat', searchName: 'barbell back squat', primaryMuscles: ['quads'], secondaryMuscles: [],
    equipmentType: 'barbell', measure: 'weight_reps', seedKey: 'fedb:squat', archived: false, aliases: [],
  });
  /** One session on `day` (bench unless `exerciseId`), sets a minute apart from 18:00, finished 30 minutes in unless `open`. */
  const workout = async (day: string, weights: number[], open = false, exerciseId = String(bench)) => {
    const session = await service.start(ME, { requestId: randomUUID(), day }, at(day, 18));
    const exercise = await service.addExercise(ME, session.id, { requestId: randomUUID(), exerciseId });
    for (const [index, weightGrams] of weights.entries()) {
      await service.addSet(ME, session.id, exercise.id, { requestId: randomUUID(), reps: 5, weightGrams }, at(day, 18, index + 1));
    }
    if (!open) await service.finish(ME, session.id, 'now', at(day, 18, 30));
    return session.id;
  };
  return { summary, workout, profileRows, plans, sessions, workoutExercises, squat: String(squat) };
}

describe('TrainingSummaryService (spec 020 US4)', () => {
  it('is empty for someone who has never trained', async () => {
    const f = fixture();
    expect(await f.summary.summary(ME, TODAY)).toEqual({ workoutsThisWeek: 0, secondsThisWeek: 0, weightUnit: 'kg', streak: { weeks: 0, days: 0, imported: { weeks: 0, days: 0 } } });
    expect(f.profileRows.docs).toHaveLength(0); // reading the unit creates no profile
  });

  it('counts imported workouts in the streak and says how much of it they are (LP-291)', async () => {
    const f = fixture();
    await f.workout('2026-11-10', [60_000]);
    const old = await f.workout('2026-11-04', [60_000]);
    // An import from a previous app: the week of 2 Nov had nothing logged here.
    const row = f.sessions.docs.find((doc) => String(doc._id) === old);
    if (row) row.imported = { source: 'liftoff' };
    const { streak, workoutsThisWeek } = await f.summary.summary(ME, TODAY);
    expect(workoutsThisWeek).toBe(1);
    expect(streak).toEqual({ weeks: 2, days: 2, imported: { weeks: 1, days: 1 } });
  });

  it('leaves imported workouts out of the week and the last workout for a portal (LP-303)', async () => {
    const f = fixture();
    await f.workout('2026-11-09', [60_000]);
    const imported = await f.workout('2026-11-11', [60_000]);
    const row = f.sessions.docs.find((doc) => String(doc._id) === imported);
    if (row) row.imported = { source: 'liftoff' };
    const own = await f.summary.summary(ME, TODAY);
    expect(own.workoutsThisWeek).toBe(2);
    expect(own.daysSinceLast).toBe(1);
    const portal = await f.summary.summary(ME, TODAY, { withoutImports: true });
    expect(portal.workoutsThisWeek).toBe(1);
    expect(portal.secondsThisWeek).toBe(own.secondsThisWeek / 2);
    expect(portal.daysSinceLast).toBe(3);
    // The streak alone keeps them, the same figure for both (LP-291, owner 2026-12-12).
    expect(portal.streak).toEqual(own.streak);
    expect(portal.streak).toMatchObject({ weeks: 1, days: 2 });
  });

  it('never shows a portal a record set in an imported workout, though it still counts as history (LP-311)', async () => {
    const f = fixture();
    await f.workout('2026-11-01', [60_000]);
    const imported = await f.workout('2026-11-10', [100_000]);
    const row = f.sessions.docs.find((doc) => String(doc._id) === imported);
    if (row) row.imported = { source: 'liftoff' };
    expect((await f.summary.summary(ME, TODAY)).latestRecord).toMatchObject({ value: 100_000 });
    expect((await f.summary.summary(ME, TODAY, { withoutImports: true })).latestRecord).toBeUndefined();
    // An own workout on the same exercise: the imported 100 kg is still the bar to beat.
    await f.workout('2026-11-11', [80_000]);
    expect((await f.summary.summary(ME, TODAY, { withoutImports: true })).latestRecord).toBeUndefined();
    await f.workout('2026-11-12', [110_000]);
    expect((await f.summary.summary(ME, TODAY, { withoutImports: true })).latestRecord).toMatchObject({ value: 110_000, day: '2026-11-12' });
  });

  it('lists recent records newest first across exercises, not exercise by exercise (LP-326)', async () => {
    const f = fixture();
    await f.workout('2026-11-01', [60_000]);
    await f.workout('2026-11-11', [80_000]);
    await f.workout('2026-11-02', [90_000], false, f.squat);
    await f.workout('2026-11-05', [100_000], false, f.squat);
    await f.workout('2026-11-08', [110_000], false, f.squat);
    const records = await f.summary.recentRecords(ME, f.workoutExercises.docs as never, '2026-11-03', TODAY);
    const days = [...new Set(records.map((record) => `${record.exerciseName} ${record.day}`))];
    expect(days).toEqual(['Barbell Bench Press 2026-11-11', 'Barbell Back Squat 2026-11-08', 'Barbell Back Squat 2026-11-05']);
  });

  it('names the plan’s next workout for Play, only while nothing is open (issue #7)', async () => {
    const f = fixture();
    const next = { planId: 'p1', planName: 'Full body', planWorkoutId: 'fb:b', workoutName: 'Workout B' };
    f.plans.nextUp.mockResolvedValue(next);
    expect((await f.summary.summary(ME, TODAY)).nextPlanWorkout).toEqual(next);
    expect(f.plans.nextUp).toHaveBeenCalledWith(ME, TODAY);

    f.plans.nextUp.mockClear();
    await f.workout(TODAY, [60_000], true);
    const open = await f.summary.summary(ME, TODAY);
    expect(open.openSessionId).toBeDefined();
    expect(open.nextPlanWorkout).toBeUndefined();
    expect(f.plans.nextUp).not.toHaveBeenCalled();
  });

  it('carries the person’s weight unit for the card', async () => {
    const f = fixture();
    f.profileRows.docs.push({ _id: new Types.ObjectId(), userId: ME, weightUnit: 'lb', defaultRestSeconds: 90 });
    expect((await f.summary.summary(ME, TODAY)).weightUnit).toBe('lb');
  });

  it('counts this week only, and shows a record set in the last 14 days', async () => {
    const f = fixture();
    await f.workout('2026-11-01', [60_000]); // two weeks back: the baseline
    await f.workout('2026-11-06', [60_000]); // last week: counts for nothing new
    await f.workout('2026-11-10', [80_000]); // this week: beats 60 kg
    const result = await f.summary.summary(ME, TODAY);
    expect(result.workoutsThisWeek).toBe(1);
    expect(result.secondsThisWeek).toBe(30 * 60);
    expect(result.latestRecord).toMatchObject({ kind: 'heaviest', value: 80_000, day: '2026-11-10', exerciseName: 'Barbell Bench Press' });
    expect(result.daysSinceLast).toBeUndefined();
  });

  it('falls back to days since the last workout when no record is recent', async () => {
    const f = fixture();
    await f.workout('2026-10-20', [60_000]);
    await f.workout('2026-10-25', [80_000]);
    const result = await f.summary.summary(ME, TODAY);
    expect(result.latestRecord).toBeUndefined();
    expect(result.daysSinceLast).toBe(18);
    expect(result.workoutsThisWeek).toBe(0);
  });

  it('names the open session, timed to its last set', async () => {
    const f = fixture();
    const id = await f.workout(TODAY, [60_000, 60_000, 60_000], true);
    const result = await f.summary.summary(ME, TODAY);
    expect(result.openSessionId).toBe(id);
    expect(result.workoutsThisWeek).toBe(1);
    expect(result.secondsThisWeek).toBe(3 * 60);
  });
});
