/**
 * Spec 060, slice 1: reading another app's workout export. Pure: no clock, no storage; the file's
 * text in, workouts out. The formats are recognised by their column names (none is officially
 * documented; see specs/060-switch-from-another-app/plan.md):
 *
 * - `strong`: Strong and Liftoff, one row per set: Date, Duration, Workout Name, Exercise Name,
 *   Set Order, Weight, Reps, Distance, Seconds, RPE, Notes. The weight's unit is not named.
 * - `hevy`: title, start_time, end_time, exercise_title, set_index, set_type, weight_kg or
 *   weight_lbs, reps, distance_km or distance_miles, duration_seconds, rpe.
 */

import type { Measure, SetValues } from '@life-portal/shared-types';
import { setFieldsFor, validateSetValues } from './training';

export type WorkoutImportFormat = 'strong' | 'hevy';
export type ImportWeightUnit = 'kg' | 'lb';

export interface ImportedSet {
  reps?: number;
  weightGrams?: number;
  durationSeconds?: number;
  distanceMeters?: number;
  rpe?: number;
  warmup?: boolean;
}
export interface ImportedExercise {
  name: string;
  sets: ImportedSet[];
}
export interface ImportedWorkout {
  /** The local start as written in the file (`YYYY-MM-DD HH:MM:SS`), which is also its key. */
  start: string;
  day: string;
  name?: string;
  durationSeconds?: number;
  exercises: ImportedExercise[];
}
export interface ParsedWorkoutFile {
  format: WorkoutImportFormat;
  unit: ImportWeightUnit;
  /** Whether the file said its unit (Hevy) or it was worked out from the numbers (Strong, Liftoff). */
  unitStated: boolean;
  workouts: ImportedWorkout[];
}

const GRAMS_PER_POUND = 453.59237;
/**
 * LP-272: a workout said to be longer than this had its timer left running; its length is read as
 * unknown (the server then gives it an hour) rather than refusing the whole file.
 */
export const MAX_IMPORTED_WORKOUT_SECONDS = 5 * 3600;
const METRES_PER_MILE = 1609.344;

/** CSV (or tab-separated) rows: quotes, doubled quotes, a byte-order mark and CRLF line ends. */
export function parseDelimited(text: string): string[][] {
  const body = text.replace(/^\uFEFF/, '');
  const firstLine = body.slice(0, body.search(/\r?\n|$/));
  const delimiter = firstLine.includes('\t') && !firstLine.includes(',') ? '\t' : firstLine.includes(';') && !firstLine.includes(',') ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (quoted) {
      if (ch === '"') {
        if (body[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && body[i + 1] === '\n') i++;
      row.push(field);
      if (row.some((cell) => cell.trim() !== '')) rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  row.push(field);
  if (row.some((cell) => cell.trim() !== '')) rows.push(row);
  return rows;
}

const key = (header: string) => header.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

/** Which app a header row came from, or undefined for a file we do not read. */
export function detectWorkoutFormat(headers: string[]): WorkoutImportFormat | undefined {
  const keys = new Set(headers.map(key));
  if (keys.has('exercise_title') && keys.has('set_index') && keys.has('start_time')) return 'hevy';
  if (keys.has('exercise_name') && keys.has('set_order') && keys.has('date') && keys.has('weight') && keys.has('reps')) return 'strong';
  return undefined;
}

/** `02 hours 00 minutes 00 seconds`, `1h 5m`, `3600`, `01:05:00` → seconds. */
export function parseDurationText(text: string | undefined): number | undefined {
  const value = (text ?? '').trim().toLowerCase();
  if (!value) return undefined;
  if (/^\d+$/.test(value)) return Number(value) || undefined;
  const clock = value.match(/^(\d+):(\d{2})(?::(\d{2}))?$/);
  if (clock) return Number(clock[1]) * (clock[3] ? 3600 : 60) + Number(clock[2]) * (clock[3] ? 60 : 1) + Number(clock[3] ?? 0) || undefined;
  let total = 0;
  for (const [, amount, unit] of value.matchAll(/(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours|m|min|mins|minute|minutes|s|sec|secs|second|seconds)\b/g)) {
    const n = Number(amount);
    total += unit.startsWith('h') ? n * 3600 : unit.startsWith('m') ? n * 60 : n;
  }
  return total > 0 ? Math.round(total) : undefined;
}

/**
 * The unit of weights a file does not name: the one in which most of them are round to a quarter
 * (Liftoff writes kilograms converted to pounds, so 44.092452437 is 20 kg; a pound file has round
 * pounds). Ties and empty files read as kilograms.
 */
export function detectWeightUnit(weights: number[]): ImportWeightUnit {
  const nonZero = weights.filter((w) => w > 0);
  const round = (x: number) => Math.abs(x * 4 - Math.round(x * 4)) < 0.02;
  const asKg = nonZero.filter((w) => round(w)).length;
  const fromLb = nonZero.filter((w) => round((w * GRAMS_PER_POUND) / 1000)).length;
  return fromLb > asKg ? 'lb' : 'kg';
}

const number = (text: string | undefined): number | undefined => {
  const value = Number((text ?? '').trim().replace(',', '.'));
  return Number.isFinite(value) && (text ?? '').trim() !== '' ? value : undefined;
};
const positive = (value: number | undefined) => (value !== undefined && value > 0 ? value : undefined);
/** Hevy's `13 Jan 2024, 18:30` and ISO-like `2024-01-13 18:30:00` → `YYYY-MM-DD HH:MM:SS`. */
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export function normaliseStart(text: string): string | undefined {
  const value = text.trim();
  const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]} ${iso[4].padStart(2, '0')}:${iso[5]}:${iso[6] ?? '00'}`;
  const named = value.match(/^(\d{1,2}) ([A-Za-z]{3})[a-z]* (\d{4}),? (\d{1,2}):(\d{2})/);
  if (named) {
    const month = MONTHS.indexOf(named[2].toLowerCase()) + 1;
    if (month) return `${named[3]}-${String(month).padStart(2, '0')}-${named[1].padStart(2, '0')} ${named[4].padStart(2, '0')}:${named[5]}:00`;
  }
  const dateOnly = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnly) return `${value} 00:00:00`;
  return undefined;
}

/**
 * Reads a whole export. Throws an Error with a sentence for the person when the file is not one
 * we read. `unit` overrides the detected unit (the preview lets the person correct it).
 */
export function parseWorkoutFile(text: string, unit?: ImportWeightUnit): ParsedWorkoutFile {
  const rows = parseDelimited(text);
  if (rows.length < 2) throw new Error('The file is empty.');
  const headers = rows[0].map(key);
  const format = detectWorkoutFormat(rows[0]);
  if (!format) throw new Error('This is not a workout export we can read. Export your workouts as CSV from Strong, Liftoff or Hevy and choose that file.');
  const col = (name: string) => headers.indexOf(name);
  const get = (row: string[], name: string) => {
    const index = col(name);
    return index >= 0 ? row[index] : undefined;
  };
  const records = rows.slice(1);

  let stated: ImportWeightUnit | undefined;
  if (format === 'hevy') stated = col('weight_lbs') >= 0 ? 'lb' : 'kg';
  const weightColumn = format === 'hevy' ? (stated === 'lb' ? 'weight_lbs' : 'weight_kg') : 'weight';
  const chosen: ImportWeightUnit = unit ?? stated ?? detectWeightUnit(records.map((row) => number(get(row, weightColumn)) ?? 0));
  const grams = (value: number | undefined) => {
    const w = positive(value);
    return w === undefined ? undefined : Math.round(chosen === 'lb' ? w * GRAMS_PER_POUND : w * 1000);
  };

  const workouts = new Map<string, ImportedWorkout>();
  for (const row of records) {
    const start = normaliseStart(get(row, format === 'hevy' ? 'start_time' : 'date') ?? '');
    const exerciseName = (get(row, format === 'hevy' ? 'exercise_title' : 'exercise_name') ?? '').trim();
    if (!start || !exerciseName) continue;
    let workout = workouts.get(start);
    if (!workout) {
      const name = (get(row, format === 'hevy' ? 'title' : 'workout_name') ?? '').trim();
      let durationSeconds: number | undefined;
      if (format === 'hevy') {
        const end = normaliseStart(get(row, 'end_time') ?? '');
        if (end) durationSeconds = positive(Math.round((Date.parse(end.replace(' ', 'T') + 'Z') - Date.parse(start.replace(' ', 'T') + 'Z')) / 1000));
      } else durationSeconds = parseDurationText(get(row, 'duration'));
      // A timer left running (Liftoff wrote 51 hours) says nothing about the workout (LP-272).
      if (durationSeconds && durationSeconds > MAX_IMPORTED_WORKOUT_SECONDS) durationSeconds = undefined;
      workout = { start, day: start.slice(0, 10), ...(name ? { name: name.slice(0, 80) } : {}), ...(durationSeconds ? { durationSeconds } : {}), exercises: [] };
      workouts.set(start, workout);
    }
    let exercise = workout.exercises.at(-1);
    if (!exercise || exercise.name !== exerciseName) {
      exercise = workout.exercises.find((each) => each.name === exerciseName) ?? { name: exerciseName.slice(0, 120), sets: [] };
      if (!workout.exercises.includes(exercise)) workout.exercises.push(exercise);
    }
    const reps = positive(number(get(row, 'reps')));
    const weightGrams = grams(number(get(row, weightColumn)));
    const durationSeconds = positive(number(get(row, format === 'hevy' ? 'duration_seconds' : 'seconds')));
    const distance = positive(
      format === 'hevy'
        ? col('distance_miles') >= 0
          ? (number(get(row, 'distance_miles')) ?? 0) * METRES_PER_MILE
          : (number(get(row, 'distance_km')) ?? 0) * 1000
        : number(get(row, 'distance')),
    );
    const rpe = number(get(row, 'rpe'));
    const set: ImportedSet = {
      ...(reps ? { reps: Math.round(reps) } : {}),
      ...(weightGrams ? { weightGrams } : {}),
      ...(durationSeconds ? { durationSeconds: Math.round(durationSeconds) } : {}),
      ...(distance ? { distanceMeters: Math.round(distance) } : {}),
      ...(rpe && rpe >= 1 && rpe <= 10 ? { rpe: Math.round(rpe * 2) / 2 } : {}),
      ...(format === 'hevy' && (get(row, 'set_type') ?? '').trim().toLowerCase() === 'warmup' ? { warmup: true } : {}),
    };
    // A row with nothing done (no reps, time or distance) is a set planned and never logged.
    if (set.reps || set.durationSeconds || set.distanceMeters) exercise.sets.push(set);
  }
  const list = [...workouts.values()]
    .map((workout) => ({ ...workout, exercises: workout.exercises.filter((exercise) => exercise.sets.length) }))
    .filter((workout) => workout.exercises.length)
    .sort((a, b) => (a.start < b.start ? -1 : 1));
  return { format, unit: chosen, unitStated: stated !== undefined, workouts: list };
}

/** The apps whose exports are read; Strong and Liftoff share one format. */
export const WORKOUT_IMPORT_SOURCES = ['liftoff', 'strong', 'hevy'] as const;
export type WorkoutImportSource = (typeof WORKOUT_IMPORT_SOURCES)[number];
export const formatOfSource = (source: WorkoutImportSource): WorkoutImportFormat => (source === 'hevy' ? 'hevy' : 'strong');

type GuessMeasure = 'weight_reps' | 'bodyweight_reps' | 'duration' | 'distance_duration';
type GuessEquipment = 'barbell' | 'dumbbell' | 'kettlebell' | 'cable' | 'machine' | 'smith_machine' | 'band' | 'bodyweight' | 'ez_bar' | 'other';

const EQUIPMENT_WORDS: [RegExp, GuessEquipment][] = [
  [/smith/, 'smith_machine'],
  [/\bez[ -]?bar\b/, 'ez_bar'],
  [/dumbbell|\bdb\b/, 'dumbbell'],
  [/kettlebell|\bkb\b/, 'kettlebell'],
  [/cable|rope|pushdown|face pull/, 'cable'],
  [/barbell|\bbb\b/, 'barbell'],
  [/machine|press machine|leg press|hack|pulldown|leg curl|leg extension|pec deck|sled|belt squat|v squat|chest press|high row|seated row|reverse fly|chest fly/, 'machine'],
  [/\bband\b/, 'band'],
  [/pull ?ups?|chin ?ups?|dips?\b|push ?ups?|plank|knee raise|leg raise|bodyweight|glute bridge|crunch|sit ?up|captain/, 'bodyweight'],
  [/squat|deadlift|bench press|overhead press|\brow\b/, 'barbell'],
];
const MUSCLE_WORDS: [RegExp, string][] = [
  [/calf|calves/, 'calves'],
  [/tricep|pushdown|skull ?crusher|dips?\b/, 'triceps'],
  [/leg curl|hamstring curl|romanian|rdl|stiff|good morning/, 'hamstrings'],
  [/curl/, 'biceps'],
  [/squat|leg press|lunge|split|leg extension|step ?up/, 'quadriceps'],
  [/glute|hip thrust|bridge/, 'glutes'],
  [/deadlift/, 'hamstrings'],
  [/pulldown|pull ?ups?|chin ?ups?|lat\b/, 'lats'],
  [/\brow\b|high row/, 'middle_back'],
  [/face pull|reverse fly|rear delt|lateral raise|shoulder|overhead press|military/, 'shoulders'],
  [/bench|chest|fly|push ?up|pec/, 'chest'],
  [/plank|crunch|knee raise|leg raise|ab\b|abs\b|sit ?up|captain/, 'abdominals'],
  [/shrug/, 'traps'],
];

/**
 * What an exercise brought in from another app that matches none of ours is made as: its
 * equipment and main muscle from words in its name, its measure from what its sets recorded.
 * A best guess; the person can correct it in their exercise library.
 */
export function guessImportedExercise(name: string, sets: ImportedSet[]): { measure: GuessMeasure; equipmentType: GuessEquipment; primaryMuscles: string[] } {
  const text = name.toLowerCase();
  const withWeight = sets.some((set) => set.weightGrams);
  const withReps = sets.some((set) => set.reps);
  const measure: GuessMeasure = sets.some((set) => set.distanceMeters)
    ? 'distance_duration'
    : withWeight
      ? 'weight_reps'
      : withReps
        ? 'bodyweight_reps'
        : 'duration';
  const equipment = EQUIPMENT_WORDS.find(([pattern]) => pattern.test(text))?.[1] ?? (withWeight ? 'other' : 'bodyweight');
  const muscle = MUSCLE_WORDS.find(([pattern]) => pattern.test(text))?.[1];
  return { measure, equipmentType: equipment, primaryMuscles: muscle ? [muscle] : [] };
}

/** LP-270: a name from another app that says the movement was assisted ("Assisted Pull Ups"). */
export const isAssistedName = (name: string) => /\bassist(ed)?\b/i.test(name);

/**
 * An imported set as one of `measure`'s sets: only the values that measure records, a missing
 * required weight as 0 (a bodyweight warm-up of a barbell lift), and nothing when what is left is
 * not a valid set (reps logged against a timed exercise). Pure.
 */
export function fitImportedSet(measure: Measure, set: ImportedSet, options: { assisted?: boolean } = {}): SetValues | null {
  const rule = setFieldsFor(measure);
  const values: SetValues = {};
  for (const field of ['reps', 'weightGrams', 'durationSeconds', 'distanceMeters'] as const) {
    const value = set[field];
    if (value !== undefined && rule.allowed.includes(field)) values[field] = value;
  }
  // LP-270: an assisted bodyweight exercise's weight is the machine's help, which we keep as
  // assistance (body weight minus it), never as added load.
  if (options.assisted && rule.allowed.includes('assistGrams') && values.weightGrams !== undefined) {
    if (values.weightGrams > 0) values.assistGrams = values.weightGrams;
    delete values.weightGrams;
  }
  if (rule.required.includes('weightGrams') && values.weightGrams === undefined) values.weightGrams = 0;
  return validateSetValues(measure, values) ? null : values;
}

// ---------------------------------------------------------------- matching names to exercises

const WORD_FORMS: Record<string, string> = {
  ups: 'up', pullup: 'pull up', pullups: 'pull up', chinup: 'chin up', chinups: 'chin up', pushup: 'push up', pushups: 'push up',
  raises: 'raise', curls: 'curl', rows: 'row', presses: 'press', squats: 'squat', lunges: 'lunge', dips: 'dip', extensions: 'extension',
  flyes: 'fly', flys: 'fly', flies: 'fly', flye: 'fly', pulldowns: 'pulldown', pushdowns: 'pushdown', deadlifts: 'deadlift', bridges: 'bridge',
  triceps: 'tricep', biceps: 'bicep', calves: 'calf', db: 'dumbbell', dumbbells: 'dumbbell', bb: 'barbell', kb: 'kettlebell', ez: 'ezbar', ezbar: 'ezbar',
  rdl: 'romanian deadlift', ohp: 'overhead press', bands: 'band', chains: 'chain', machines: 'machine', cables: 'cable',
};
/** Words that name equipment: two names with different ones are different exercises. */
const EQUIPMENT_TOKENS = new Set(['dumbbell', 'barbell', 'kettlebell', 'cable', 'machine', 'smith', 'band', 'ezbar', 'chain', 'sled', 'lever', 'leverage', 'trap']);
/**
 * What equipment costs when their name names none: a bare "Bench Press" or "Squat" is the barbell
 * lift, a bare "Dips" is bodyweight, and bands or chains make a variation.
 */
const DEFAULT_EQUIPMENT_COST: Record<string, number> = { barbell: 0.02, dumbbell: 0.15, cable: 0.2, machine: 0.25, smith: 0.25, lever: 0.25, leverage: 0.25, band: 0.4, chain: 0.4 };
/** Words that change which exercise it is: missing one, it is another exercise. */
const MODIFIERS = new Set(['incline', 'decline', 'seated', 'standing', 'lying', 'single', 'one', 'reverse', 'front', 'rear', 'lateral', 'hack', 'sumo', 'romanian', 'overhead', 'preacher', 'hammer', 'side', 'assisted', 'weighted', 'bulgarian', 'split', 'pistol']);
/** Grip and stance words: they change an exercise less. */
const MINOR_MODIFIERS = new Set(['wide', 'close', 'narrow', 'neutral']);
/** Words that say nothing about which exercise it is. */
const FILLER = new Set(['with', 'the', 'a', 'on', 'to', 'of', 'and', 'attachment', 'grip', 'medium', 'version', 'exercise']);

function tokens(name: string): string[] {
  const words = name
    .toLowerCase()
    .replace(/e-?z[ -]?bar/g, 'ezbar')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .flatMap((word) => (WORD_FORMS[word] ?? word).split(' '))
    .filter((word) => word && !FILLER.has(word));
  return [...new Set(words)];
}

/**
 * How alike an exercise name from another app and one of ours are, 0 to 1: the share of words
 * they have in common (plurals and spellings evened out), less for extra words ours adds ("Squat
 * Jerk", "With Bands"), and nearly nothing when they name different equipment. Pure.
 */
export function exerciseNameScore(theirs: string, ours: string): number {
  const a = tokens(theirs);
  const b = tokens(ours);
  if (!a.length || !b.length) return 0;
  const shared = a.filter((word) => b.includes(word)).length;
  if (!shared) return 0;
  let score = shared / a.length;
  const equipmentA = a.filter((word) => EQUIPMENT_TOKENS.has(word));
  for (const word of b.filter((each) => !a.includes(each))) {
    if (EQUIPMENT_TOKENS.has(word)) score -= equipmentA.length ? 0.6 : (DEFAULT_EQUIPMENT_COST[word] ?? 0.2);
    else if (MODIFIERS.has(word)) score -= 0.3;
    else if (MINOR_MODIFIERS.has(word)) score -= 0.15;
    else score -= 0.2;
  }
  for (const word of a.filter((each) => !b.includes(each))) {
    if (EQUIPMENT_TOKENS.has(word)) score -= 0.3;
    else if (MODIFIERS.has(word)) score -= 0.25;
    else if (MINOR_MODIFIERS.has(word)) score -= 0.1;
  }
  if (a.length === b.length && shared === a.length) score += 0.2;
  return Math.max(0, Math.min(1, score));
}

/** The best of `candidates` for a name (each scored on its name and aliases), best first, above a floor. */
export function rankImportMatches<T extends { name: string; aliases?: string[] }>(theirs: string, candidates: readonly T[], limit = 5, floor = 0.72): T[] {
  return candidates
    .map((candidate) => ({ candidate, score: Math.max(...[candidate.name, ...(candidate.aliases ?? [])].map((each) => exerciseNameScore(theirs, each))) }))
    .filter((item) => item.score >= floor)
    .sort((x, y) => y.score - x.score || x.candidate.name.length - y.candidate.name.length)
    .slice(0, limit)
    .map((item) => item.candidate);
}
