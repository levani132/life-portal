import { detectWeightUnit, fitImportedSet, isAssistedName, rankImportMatches, guessImportedExercise, parseDelimited, parseDurationText, parseWorkoutFile } from './workout-import';

// Made-up rows in the exact shape of a Liftoff (and Strong) export: kilograms written as pounds.
const LIFTOFF = [
  'Date,Duration,Workout Name,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,RPE,Notes',
  '2026-06-11 21:39:59,01 hours 05 minutes 30 seconds,,Squat,0,0,15,0,0,,',
  '2026-06-11 21:39:59,01 hours 05 minutes 30 seconds,,Squat,1,132.277357311,8,0,0,,',
  '2026-06-11 21:39:59,01 hours 05 minutes 30 seconds,,Plank,0,0,0,0,90,,',
  '2026-06-13 19:11:39,00 hours 50 minutes 00 seconds,Upper,Bench Press,0,88.184904874,10,0,0,,',
  '2026-06-13 19:11:39,00 hours 50 minutes 00 seconds,Upper,Bench Press,1,0,0,0,0,,',
].join('\r\n');

describe('reading a workout export (spec 060)', () => {
  it('reads a Liftoff file: kilograms written as pounds, timed sets, empty names, sets never done', () => {
    const file = parseWorkoutFile('\uFEFF' + LIFTOFF);
    expect(file).toMatchObject({ format: 'strong', unit: 'lb', unitStated: false });
    expect(file.workouts).toHaveLength(2);
    const [legs, upper] = file.workouts;
    expect(legs).toMatchObject({ start: '2026-06-11 21:39:59', day: '2026-06-11', durationSeconds: 3930 });
    expect(legs.name).toBeUndefined();
    expect(legs.exercises.map((e) => e.name)).toEqual(['Squat', 'Plank']);
    // 132.277357311 lb is 60 kg; a bodyweight set has no weight; the plank is 90 seconds.
    expect(legs.exercises[0].sets).toEqual([{ reps: 15 }, { reps: 8, weightGrams: 60_000 }]);
    expect(legs.exercises[1].sets).toEqual([{ durationSeconds: 90 }]);
    // The empty set (no reps, no time) was planned, never done.
    expect(upper).toMatchObject({ name: 'Upper', exercises: [{ name: 'Bench Press', sets: [{ reps: 10, weightGrams: 40_000 }] }] });
  });

  it('reads a timer left running as an unknown length, not as a 51-hour workout (LP-272)', () => {
    const forgot = LIFTOFF.replace(/00 hours 50 minutes 00 seconds/g, '51 hours 01 minutes 28 seconds');
    const [legs, upper] = parseWorkoutFile(forgot).workouts;
    expect(legs.durationSeconds).toBe(3930);
    expect(upper.durationSeconds).toBeUndefined();
  });

  it('takes a unit the person chose over the detected one', () => {
    expect(parseWorkoutFile(LIFTOFF, 'kg').workouts[0].exercises[0].sets[1].weightGrams).toBe(132_277);
  });

  it('reads a Hevy file, whose columns name the unit, with warm-ups and an end time', () => {
    const hevy = [
      'title,start_time,end_time,description,exercise_title,superset_id,exercise_notes,set_index,set_type,weight_kg,reps,distance_km,duration_seconds,rpe',
      'Push,"13 Jan 2024, 18:30","13 Jan 2024, 19:20",,Bench Press (Barbell),,,0,warmup,40,10,,,',
      'Push,"13 Jan 2024, 18:30","13 Jan 2024, 19:20",,Bench Press (Barbell),,,1,normal,80,5,,,8.5',
    ].join('\n');
    const file = parseWorkoutFile(hevy);
    expect(file).toMatchObject({ format: 'hevy', unit: 'kg', unitStated: true });
    expect(file.workouts[0]).toMatchObject({ start: '2024-01-13 18:30:00', name: 'Push', durationSeconds: 3000 });
    expect(file.workouts[0].exercises[0].sets).toEqual([
      { reps: 10, weightGrams: 40_000, warmup: true },
      { reps: 5, weightGrams: 80_000, rpe: 8.5 },
    ]);
  });

  it('refuses a file that is not a workout export, with a sentence for the person', () => {
    expect(() => parseWorkoutFile('Date,Calories\n2026-01-01,2000')).toThrow(/not a workout export/);
  });

  it('parses quoted fields, tabs and durations in several shapes', () => {
    expect(parseDelimited('a,"b, c","say ""hi"""\n1,2,3')).toEqual([['a', 'b, c', 'say "hi"'], ['1', '2', '3']]);
    expect(parseDelimited('a\tb\n1\t2')).toEqual([['a', 'b'], ['1', '2']]);
    expect(parseDurationText('02 hours 00 minutes 00 seconds')).toBe(7200);
    expect(parseDurationText('1h 5m')).toBe(3900);
    expect(parseDurationText('01:05:00')).toBe(3900);
    expect(parseDurationText('')).toBeUndefined();
  });

  it('reads weights as kilograms when they are round in kilograms', () => {
    expect(detectWeightUnit([20, 22.5, 60])).toBe('kg');
    expect(detectWeightUnit([44.092452437, 132.277357311])).toBe('lb');
    expect(detectWeightUnit([])).toBe('kg');
  });
});

describe('making an unknown imported exercise (spec 060)', () => {
  it('guesses equipment, muscle and measure from the name and the sets', () => {
    expect(guessImportedExercise('Dumbbell Bulgarian Split Squat', [{ reps: 10, weightGrams: 10_000 }])).toEqual({ measure: 'weight_reps', equipmentType: 'dumbbell', primaryMuscles: ['quadriceps'] });
    expect(guessImportedExercise('Tricep Rope Pushdown', [{ reps: 12, weightGrams: 20_000 }])).toEqual({ measure: 'weight_reps', equipmentType: 'cable', primaryMuscles: ['triceps'] });
    expect(guessImportedExercise('Side Plank', [{ durationSeconds: 40 }])).toEqual({ measure: 'duration', equipmentType: 'bodyweight', primaryMuscles: ['abdominals'] });
    expect(guessImportedExercise('Hanging Knee Raise', [{ reps: 12 }])).toMatchObject({ measure: 'bodyweight_reps', equipmentType: 'bodyweight' });
    expect(guessImportedExercise('Lying Leg Curl', [{ reps: 12, weightGrams: 40_000 }])).toMatchObject({ equipmentType: 'machine', primaryMuscles: ['hamstrings'] });
  });
});

describe('fitting an imported set to an exercise (spec 060)', () => {
  it('keeps what the measure records and drops what it cannot hold', () => {
    expect(fitImportedSet('weight_reps', { reps: 15 })).toEqual({ reps: 15, weightGrams: 0 });
    expect(fitImportedSet('weight_reps', { reps: 8, weightGrams: 60_000, durationSeconds: 30 })).toEqual({ reps: 8, weightGrams: 60_000 });
    expect(fitImportedSet('duration', { durationSeconds: 90 })).toEqual({ durationSeconds: 90 });
    expect(fitImportedSet('duration', { reps: 10 })).toBeNull();
    // LP-270: an assisted pull-up's weight is the help, kept as assistance.
    expect(fitImportedSet('bodyweight_reps', { reps: 8, weightGrams: 20_000 }, { assisted: true })).toEqual({ reps: 8, assistGrams: 20_000 });
    expect(fitImportedSet('bodyweight_reps', { reps: 8, weightGrams: 0 }, { assisted: true })).toEqual({ reps: 8 });
    expect(fitImportedSet('bodyweight_reps', { reps: 8, weightGrams: 10_000 })).toEqual({ reps: 8, weightGrams: 10_000 });
    expect(isAssistedName('Assisted Pull Ups')).toBe(true);
    expect(isAssistedName('Pull Ups')).toBe(false);
  });
});

describe('matching exercise names from another app (spec 060)', () => {
  // Names from our catalogue that used to be picked wrongly, and the right ones beside them.
  const ours = [
    'Squat Jerk', 'Squats - With Bands', 'Barbell Squat', 'Bench Press - Powerlifting', 'Barbell Bench Press - Medium Grip',
    'Dumbbell Bench Press', 'Incline Dumbbell Press', 'Lateral Raise - With Bands', 'Side Lateral Raise', 'Cable Incline Pushdown',
    'Triceps Pushdown - Rope Attachment', 'Push Up to Side Plank', 'Side Bridge', 'Rowing, Stationary', 'Seated Cable Rows',
    'Romanian Deadlift', 'Hammer Curls', 'Dumbbell Incline Row', 'Hammer Grip Incline DB Bench Press', 'Dip Machine', 'Dips - Chest Version', 'Wide-Grip Lat Pulldown', 'Close-Grip Front Lat Pulldown', 'Pullups', 'Weighted Pull Ups',
  ].map((name) => ({ name }));
  const best = (name: string) => rankImportMatches(name, ours)[0]?.name;

  it('prefers the same words, the same equipment and no extra words', () => {
    expect(best('Tricep Rope Pushdown')).toBe('Triceps Pushdown - Rope Attachment');
    expect(best('Hammer Curl')).toBe('Hammer Curls');
    expect(best('Pull Ups')).toBe('Pullups');
    expect(best('Squat')).toBe('Barbell Squat');
    expect(best('Lat Pulldown')).toBe('Wide-Grip Lat Pulldown');
    expect(best('Incline Dumbbell Bench Press')).toBe('Incline Dumbbell Press');
    // A bare lift is the barbell one, a bare "Dips" the bodyweight one.
    expect(best('Bench Press')).toBe('Barbell Bench Press - Medium Grip');
    expect(best('Dips')).toBe('Dips - Chest Version');
  });

  it('never swaps the equipment, and offers nothing rather than something wrong', () => {
    expect(best('Dumbbell Lateral Raise')).not.toBe('Lateral Raise - With Bands');
    expect(best('Dumbbell Romanian Deadlift')).toBeUndefined();
    expect(best('Machine Row')).toBeUndefined();
    expect(best('Dumbbell Row')).toBeUndefined();
    expect(best('Side Plank')).not.toBe('Push Up to Side Plank');
  });
});
