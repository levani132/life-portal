/**
 * LP-143: `GET /widgets/today`, the numbers the phone's widgets draw: today's food, the logging
 * streak (which an empty morning does not break) and the training week, for the person only.
 */
import { randomUUID } from 'node:crypto';
import type { WidgetSnapshot } from '@life-portal/shared-types';
import { addDays } from '@life-portal/shared-domain';
import { startApi, type TestApi } from './harness';

let api: TestApi;
beforeAll(async () => {
  api = await startApi();
});
afterAll(() => api?.close());

const today = new Date().toISOString().slice(0, 10);

it('shows today, the logging streak and the training week', async () => {
  const ana = await api.account('widgets-ana');
  const other = await api.account('widgets-other');
  const oats = (await api.call<{ id: string }>(ana, 'POST', '/nutrition/foods', { name: 'Widget oats', unit: 'g', servingSize: 60, entryMode: 'per_100', energyKcal: 400, proteinMg: 10_000, fatMg: 5_000, carbMg: 60_000 })).body.id;
  for (const back of [3, 2, 1]) await api.call(ana, 'POST', '/nutrition/entries', { day: addDays(today, -back), slot: 'breakfast', foodId: oats, amount: 100 });

  // An empty morning: yesterday's streak of three still stands.
  let snapshot = (await api.call<WidgetSnapshot>(ana, 'GET', `/widgets/today?today=${today}`)).body;
  expect(snapshot).toMatchObject({ day: today, dayStartHour: 4, food: { eatenKcal: 0, loggingStreakDays: 3, loggedToday: false } });

  await api.call(ana, 'POST', '/nutrition/entries', { day: today, slot: 'lunch', foodId: oats, amount: 150 });
  const press = (await api.call<{ id: string }>(ana, 'POST', '/training/exercises', { name: 'Widget press', primaryMuscles: ['chest'], equipmentType: 'barbell', measure: 'weight_reps' })).body.id;
  const plan = (await api.call<{ id: string; workouts: { id: string }[] }>(ana, 'POST', '/training/plans', {
    requestId: randomUUID(),
    name: 'Widget plan',
    workouts: [{ name: 'Day A', exercises: [{ exerciseId: press, targets: [{ type: 'working', reps: 5 }] }] }, { name: 'Day B', exercises: [{ exerciseId: press, targets: [{ type: 'working', reps: 5 }] }] }],
  })).body;
  const started = (await api.call<{ id: string }>(ana, 'POST', '/training/sessions', { requestId: randomUUID(), day: today, planId: plan.id, planWorkoutId: plan.workouts[0].id })).body;
  snapshot = (await api.call<WidgetSnapshot>(ana, 'GET', `/widgets/today?today=${today}`)).body;
  expect(snapshot.training).toMatchObject({ inProgress: true });
  const row = (await api.call<{ id: string }>(ana, 'POST', `/training/sessions/${started.id}/exercises`, { requestId: randomUUID(), exerciseId: press })).body;
  await api.call(ana, 'POST', `/training/sessions/${started.id}/exercises/${row.id}/sets`, { requestId: randomUUID(), reps: 5, weightGrams: 60_000 });
  const finished = await api.call(ana, 'POST', `/training/sessions/${started.id}/finish`, { endedAt: new Date().toISOString() });
  expect(finished.status).toBeLessThan(300);

  snapshot = (await api.call<WidgetSnapshot>(ana, 'GET', `/widgets/today?today=${today}`)).body;
  expect(snapshot.food).toMatchObject({ eatenKcal: 600, proteinEatenG: 15, carbEatenG: 90, fatEatenG: 8, loggingStreakDays: 4, loggedToday: true });
  // Oats were breakfast three times and lunch once: one button at each, with the last amount.
  expect(snapshot.food!.quickLog.breakfast).toEqual([{ foodId: oats, name: 'Widget oats', amount: 100, unit: 'g', energyKcal: 400, proteinMg: 10_000, carbMg: 60_000, fatMg: 5_000 }]);
  expect(snapshot.food!.quickLog.lunch?.[0]).toMatchObject({ foodId: oats, amount: 150 });
  expect(snapshot.training).toMatchObject({ inProgress: false, streakWeeks: 1, next: { planId: plan.id, planWorkoutId: plan.workouts[1].id, planName: 'Widget plan', workoutName: 'Day B' } });
  expect(snapshot.training!.workoutsThisWeek).toBeGreaterThanOrEqual(1);
  // The widget shows Home's card (LP-273): this week with its time, workouts, the day streak, then
  // a record or the last workout.
  expect(snapshot.training!.card.subtitle).toBe('this week · 0 min');
  expect(snapshot.training!.card.stats.map((stat) => stat.label)).toEqual(['Workouts', 'Day streak', 'Last workout']);

  // Someone else sees only their own (empty) day.
  const theirs = (await api.call<WidgetSnapshot>(other, 'GET', `/widgets/today?today=${today}`)).body;
  expect(theirs.food).toMatchObject({ eatenKcal: 0, loggingStreakDays: 0 });
  expect(theirs.training?.next).toBeUndefined();
});
