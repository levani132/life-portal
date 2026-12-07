/**
 * Spec 060: workouts brought in from another app's export are the person's history and records,
 * and count for nothing compared or shown to others. A second import of the same file adds nothing.
 */
import type { SessionListItem, TrainingLevel, WorkoutImportMatch, WorkoutImportResult } from '@life-portal/shared-types';
import { parseWorkoutFile } from '@life-portal/shared-domain';
import { startApi, type TestApi } from './harness';

let api: TestApi;
beforeAll(async () => {
  api = await startApi();
});
afterAll(() => api?.close());

// Made-up rows in a Liftoff export's exact shape (kilograms written as pounds).
const FILE = [
  'Date,Duration,Workout Name,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,RPE,Notes',
  '2026-06-11 21:39:59,01 hours 00 minutes 00 seconds,,Bench Press,0,88.184904874,10,0,0,,',
  '2026-06-11 21:39:59,01 hours 00 minutes 00 seconds,,Bench Press,1,132.277357311,6,0,0,,',
  '2026-06-11 21:39:59,01 hours 00 minutes 00 seconds,,Zorbatron Hold,0,0,0,0,45,,',
  '2026-06-13 19:11:39,00 hours 45 minutes 00 seconds,,Bench Press,0,132.277357311,8,0,0,,',
].join('\n');

describe('importing workouts from another app', () => {
  it('matches names, writes finished workouts once, and keeps them out of the level', async () => {
    const ana = await api.account('ana');
    const before = await api.call<TrainingLevel>(ana, 'GET', '/training/level');

    const file = parseWorkoutFile(FILE);
    const names = [...new Set(file.workouts.flatMap((w) => w.exercises.map((e) => e.name)))];
    const match = await api.call<WorkoutImportMatch[]>(ana, 'POST', '/training/import/match', { names });
    expect(match.status).toBe(201);
    const bench = match.body.find((m) => m.name === 'Bench Press')!.suggestions.find((s) => s.measure === 'weight_reps')!;
    expect(bench).toBeDefined();
    expect(match.body.find((m) => m.name === 'Zorbatron Hold')!.suggestions).toEqual([]);
    const hold = await api.call<{ id: string }>(ana, 'POST', '/training/exercises', { name: 'Zorbatron Hold', primaryMuscles: ['abdominals'], equipmentType: 'bodyweight', measure: 'duration' });

    const ids: Record<string, string> = { 'Bench Press': bench.id, 'Zorbatron Hold': hold.body.id };
    const body = {
      source: 'liftoff',
      tzOffsetMinutes: -240,
      workouts: file.workouts.map(({ day: _day, ...w }) => ({ ...w, exercises: w.exercises.map((e) => ({ exerciseId: ids[e.name], sets: e.sets })) })),
    };
    const first = await api.call<WorkoutImportResult>(ana, 'POST', '/training/import', body);
    expect(first.body).toEqual({ created: 2, skipped: 0, sets: 4 });
    expect((await api.call<WorkoutImportResult>(ana, 'POST', '/training/import', body)).body).toEqual({ created: 0, skipped: 2, sets: 0 });

    const list = await api.call<{ sessions: SessionListItem[] }>(ana, 'GET', '/training/sessions');
    const imported = list.body.sessions.filter((s) => s.importedFrom === 'liftoff');
    expect(imported.map((s) => s.day).sort()).toEqual(['2026-06-11', '2026-06-13']);
    // 21:39:59 in UTC+4 is 17:39:59 UTC.
    expect(imported.find((s) => s.day === '2026-06-11')!.startedAt).toBe('2026-06-11T17:39:59.000Z');

    // Never compared: the level is what it was.
    expect((await api.call<TrainingLevel>(ana, 'GET', '/training/level')).body.xp).toBe(before.body.xp);
    // Not a post either.
    const share = await api.call(ana, 'POST', '/posts/preview', { training: { kind: 'workout', sessionId: imported[0].id } });
    expect(share.status).toBe(400);
  });
});
