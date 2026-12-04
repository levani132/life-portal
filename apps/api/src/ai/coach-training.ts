import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  MEAL_PLAN_LIMITS,
  MEAL_SLOTS,
  PLAN_LIMITS,
  type AiCard,
  type AiLogItem,
  type AiMealPlanCard,
  type AiTrainingPlanCard,
  type ExerciseListItem,
  type MealSlot,
  type PlanTarget,
  type WorkoutSet,
} from '@life-portal/shared-types';
import { NutritionService } from '../nutrition/nutrition.service';
import { MealPlansService } from '../nutrition/meal-plans';
import { WorldFoodsService } from '../nutrition/world-foods';
import { CatalogueService } from '../training/catalogue.service';
import { PlansService } from '../training/plans.service';
import { SessionsService } from '../training/sessions.service';
import { TrainingSummaryService } from '../training/summary.service';
import { TrainingRankService } from '../training/rank.service';
import { TrainingProfileService } from '../training/profile.service';
import { ProgressService } from '../training/progress.service';
import { TrainingLevelService } from '../training/level.service';
import type { ChatTool } from './chat-providers';

/**
 * LP-119/120/121: what the AI coach knows about the person's training, and the plans it can
 * propose. Reads go through Training's own services, so the coach sees exactly what the person's
 * own Training screens show them, nothing of anyone else's. Proposals are cards: nothing is saved
 * until the person taps Save, and then through the same writes as the plan editors.
 */
export const TRAINING_TOOLS: ChatTool[] = [
  {
    name: 'get_training',
    description:
      'The person\'s training: workouts this week, level, their training plans (and what is next), and their recent workouts (day, plan, minutes, exercises). Use before talking about their training or proposing a plan.',
    parameters: { type: 'object', properties: { days: { type: 'integer', description: 'How far back for recent workouts, 1 to 60.' } }, required: ['days'], additionalProperties: false },
  },
  {
    name: 'get_workout',
    description: 'One workout in full: every exercise with its sets (weight, reps, time, distance). The id comes from get_training.',
    parameters: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false },
  },
  {
    name: 'get_exercise',
    description:
      'One exercise\'s history for the person: their recent sessions of it with sets, estimated one-rep max, records, and strength rank. By name; it answers with the closest exercise it found.',
    parameters: { type: 'object', properties: { name: { type: 'string', description: 'e.g. "bench press".' } }, required: ['name'], additionalProperties: false },
  },
  {
    name: 'search_exercises',
    description:
      'Find exercises the person can use (the shared catalogue and their own) by name, muscle or equipment. Returns refs "ex:<id>" for propose_workout_plan. Look up every exercise of a plan in ONE call: put all the names in query, separated by ";" (e.g. "bench press; lat pulldown; cable fly"). Use empty strings for filters you do not need.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'One name, or several separated by ";" (up to 15), or empty.' },
        muscle: { type: 'string', description: 'A muscle such as chest, back, quadriceps, hamstrings, glutes, shoulders, biceps, triceps, abdominals, calves; or empty.' },
        equipment: { type: 'string', description: 'barbell, dumbbell, kettlebell, cable, machine, band, bodyweight, plate, other; or empty.' },
      },
      required: ['query', 'muscle', 'equipment'],
      additionalProperties: false,
    },
  },
  {
    name: 'propose_workout_plan',
    strict: false,
    description:
      'Show the person a card with a training plan to save: workouts (days) of exercises from search_exercises, each with its sets. Nothing is saved until they tap Save. Fit it to what they told you (days a week, equipment, goal, level) and to their history.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        description: { type: 'string', description: 'One or two sentences on who it is for and how to progress, or empty.' },
        workouts: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'e.g. "Upper A" or "Monday: legs".' },
              exercises: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    ref: { type: 'string', description: 'An "ex:<id>" ref from search_exercises.' },
                    sets: { type: 'integer', description: 'Working sets, 1 to 10.' },
                    reps: { type: 'integer', description: 'Reps per set (the bottom of a range), or 0 for a timed exercise.' },
                    repsMax: { type: 'integer', description: 'The top of a rep range, or 0 for a fixed number.' },
                    seconds: { type: 'integer', description: 'Seconds per set for a timed exercise, or 0.' },
                    weightKg: { type: 'number', description: 'A starting weight in kg from their history, or 0 to leave it for them.' },
                    restSeconds: { type: 'integer', description: 'Rest between sets, 0 to 900.' },
                    note: { type: 'string', description: 'A short cue, or empty.' },
                  },
                  required: ['ref', 'sets', 'reps', 'repsMax', 'seconds', 'weightKg', 'restSeconds', 'note'],
                  additionalProperties: false,
                },
              },
            },
            required: ['name', 'exercises'],
            additionalProperties: false,
          },
        },
      },
      required: ['name', 'description', 'workouts'],
      additionalProperties: false,
    },
  },
  {
    name: 'propose_meal_plan',
    strict: false,
    description:
      'Show the person a card with a meal plan to save: days of meals, each food a ref from search_foods with grams or ml. Nothing is saved until they tap Save. Aim each day at their targets; prefer their own foods.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        description: { type: 'string', description: 'One or two sentences, or empty.' },
        days: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'e.g. "Day 1" or "Training day".' },
              meals: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    slot: { type: 'string', enum: [...MEAL_SLOTS] },
                    ref: { type: 'string', description: 'A ref from search_foods.' },
                    amount: { type: 'number', description: 'Grams or ml.' },
                  },
                  required: ['slot', 'ref', 'amount'],
                  additionalProperties: false,
                },
              },
            },
            required: ['name', 'meals'],
            additionalProperties: false,
          },
        },
      },
      required: ['name', 'description', 'days'],
      additionalProperties: false,
    },
  },
];

export const TRAINING_TOOL_NAMES = new Set(TRAINING_TOOLS.map((tool) => tool.name));

const kg = (grams?: number) => (grams == null ? undefined : `${Math.round(grams / 100) / 10} kg`);
const minutes = (seconds: number) => `${Math.round(seconds / 60)} min`;
const daysBefore = (day: string, count: number) => {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() - count);
  return date.toISOString().slice(0, 10);
};

/** A record's value in its own unit (records keep grams, reps, seconds, metres, or s/km). */
function recordValue(kind: string, value: number): string {
  if (kind === 'heaviest' || kind === 'best_1rm' || kind === 'best_volume') return kg(value) ?? String(value);
  if (kind === 'longest' || kind === 'longest_duration') return `${value} s`;
  if (kind === 'farthest' || kind === 'longest_distance') return `${value} m`;
  if (kind === 'fastest_pace') return `${value} s/km`;
  return `${value} reps`;
}

/** A set as the coach reads it: "60 kg × 8", "bodyweight × 12", "45 s", "2,000 m in 9 min". */
export function setText(set: Pick<WorkoutSet, 'reps' | 'weightGrams' | 'assistGrams' | 'durationSeconds' | 'distanceMeters' | 'type'>): string {
  const parts: string[] = [];
  if (set.reps != null) parts.push(set.weightGrams != null ? `${kg(set.weightGrams)} × ${set.reps}` : set.assistGrams != null ? `assisted ${kg(set.assistGrams)} × ${set.reps}` : `${set.reps} reps`);
  if (set.distanceMeters != null) parts.push(`${set.distanceMeters} m`);
  if (set.durationSeconds != null) parts.push(set.durationSeconds >= 120 ? minutes(set.durationSeconds) : `${set.durationSeconds} s`);
  const text = parts.join(' in ') || 'set';
  return set.type && set.type !== 'working' ? `${text} (${set.type})` : text;
}

/** The targets of one proposed exercise, the way the plan editor stores them. Pure. */
export function proposedTargets(input: { sets: number; reps: number; repsMax: number; seconds: number; weightKg: number }, measure: ExerciseListItem['measure']): PlanTarget[] {
  const sets = Math.min(10, Math.max(1, Math.round(input.sets) || 3));
  const reps = Math.max(0, Math.round(input.reps) || 0);
  const repsMax = Math.round(input.repsMax) > reps ? Math.round(input.repsMax) : 0;
  const seconds = Math.max(0, Math.round(input.seconds) || 0);
  const weightGrams = input.weightKg > 0 ? Math.round(input.weightKg * 1000) : 0;
  const one: PlanTarget = { type: 'working' };
  if (measure === 'duration' || measure === 'distance_duration') one.durationSeconds = seconds || 30;
  else {
    one.reps = reps || 8;
    if (repsMax) one.repsMax = repsMax;
    if (measure === 'weight_reps' && weightGrams) one.weightGrams = weightGrams;
  }
  return Array.from({ length: sets }, () => ({ ...one }));
}

@Injectable()
export class CoachTrainingTools {
  constructor(
    private readonly catalogue: CatalogueService,
    private readonly plans: PlansService,
    private readonly sessions: SessionsService,
    private readonly summary: TrainingSummaryService,
    private readonly rank: TrainingRankService,
    private readonly profile: TrainingProfileService,
    private readonly progress: ProgressService,
    private readonly level: TrainingLevelService,
    private readonly nutrition: NutritionService,
    private readonly world: WorldFoodsService,
    private readonly mealPlans: MealPlansService,
  ) {}

  /** One line for the coach's context each turn: enough to know whether to look further. */
  async contextLine(userId: string, today: string): Promise<string> {
    try {
      const [summary, list] = await Promise.all([this.summary.summary(userId, today), this.plans.list(userId)]);
      const plans = list.own.map((plan) => plan.name).slice(0, 5);
      return `Training: ${summary.workoutsThisWeek} workout(s) this week${summary.daysSinceLast != null ? `, last one ${summary.daysSinceLast} day(s) ago` : ''}${plans.length ? `; their plans: ${plans.join(', ')}` : '; no plans of their own yet'}${summary.nextPlanWorkout ? `; next up: ${summary.nextPlanWorkout.workoutName}` : ''}. get_training has the details.`;
    } catch {
      return 'Training: not available.';
    }
  }

  /** One tool call. Never throws: a problem is the answer. */
  async run(userId: string, today: string, name: string, args: Record<string, unknown>, cards: AiCard[]): Promise<string> {
    switch (name) {
      case 'get_training':
        return this.training(userId, today, Math.min(60, Math.max(1, Math.round(Number(args['days']) || 14))));
      case 'get_workout':
        return this.workout(userId, typeof args['id'] === 'string' ? args['id'] : '');
      case 'get_exercise':
        return this.exercise(userId, today, typeof args['name'] === 'string' ? args['name'] : '');
      case 'search_exercises':
        return this.searchExercises(userId, args);
      case 'propose_workout_plan':
        return this.proposeWorkoutPlan(userId, args, cards);
      case 'propose_meal_plan':
        return this.proposeMealPlan(userId, args, cards);
      default:
        return `There is no tool called ${name}.`;
    }
  }

  private async training(userId: string, today: string, days: number): Promise<string> {
    const [summary, level, profile, list, page] = await Promise.all([
      this.summary.summary(userId, today),
      this.level.level(userId, today).catch(() => undefined),
      this.profile.read(userId),
      this.plans.list(userId),
      this.sessions.list(userId),
    ]);
    const from = daysBefore(today, days - 1);
    const recent = page.sessions.filter((session) => session.day >= from && session.status === 'finished').slice(0, 20);
    const lines = [
      `Unit they use: ${profile.weightUnit}. Default rest ${profile.defaultRestSeconds} s.${level ? ` Level ${level.level}.` : ''}`,
      `This week: ${summary.workoutsThisWeek} workout(s), ${minutes(summary.secondsThisWeek)}.${summary.latestRecord ? ` Latest record: ${summary.latestRecord.exerciseName} (${summary.latestRecord.kind}) on ${summary.latestRecord.day}.` : ''}`,
      list.own.length
        ? `Their plans: ${list.own.map((plan) => `${plan.name} (${plan.workoutCount} workouts${plan.lastDoneDay ? `, last done ${plan.lastDoneDay}` : ''}${plan.nextWorkout ? `, next: ${plan.nextWorkout.name}` : ''})`).join('; ')}.`
        : 'No plans of their own yet.',
      recent.length ? `Workouts in the last ${days} day(s), newest first (id | day | plan | minutes | exercises):` : `No finished workouts in the last ${days} day(s).`,
      ...recent.map((session) => `${session.id} | ${session.day} | ${session.plan ? `${session.plan.planName}: ${session.plan.workoutName}` : 'free workout'} | ${Math.round(session.durationSeconds / 60)} | ${session.exerciseNames.join(', ')} (${session.setCount} sets)`),
    ];
    return lines.join('\n');
  }

  private async workout(userId: string, id: string): Promise<string> {
    if (!/^[0-9a-f]{24}$/.test(id)) return 'Give a workout id from get_training.';
    const session = await this.sessions.detail(userId, id).catch(() => null);
    if (!session) return 'No such workout.';
    return [
      `${session.day}${session.plan ? `, ${session.plan.planName}: ${session.plan.workoutName}` : ''}, ${minutes(session.durationSeconds)}${session.notes ? `. Notes: ${session.notes.slice(0, 200)}` : ''}`,
      ...session.exercises.map((exercise) => `${exercise.snapshot.name}: ${exercise.sets.map(setText).join(', ') || 'no sets'}`),
    ].join('\n');
  }

  private async findExercise(userId: string, name: string): Promise<ExerciseListItem | undefined> {
    const words = name.trim().slice(0, 60);
    if (words.length < 2) return undefined;
    return (await this.catalogue.list(userId, { q: words, limit: 1 }))[0];
  }

  private async exercise(userId: string, today: string, name: string): Promise<string> {
    const found = await this.findExercise(userId, name);
    if (!found) return `No exercise matches "${name}".`;
    const [history, rank] = await Promise.all([this.progress.history(userId, found.id), this.rank.rank(userId, found.id, today).catch(() => undefined)]);
    if (!history.sessions.length) return `${found.name}: they have not logged it yet.`;
    const best = (session: (typeof history.sessions)[number]) => (session.oneRepMax ? `, estimated 1RM ${kg(session.oneRepMax.valueGrams)}` : '');
    return [
      `${found.name} (${found.primaryMuscles.join(', ')}, ${found.equipmentType}):`,
      ...history.sessions.slice(0, 8).map((session) => `${session.day}: ${session.sets.map(setText).join(', ')}${best(session)}`),
      history.records.length ? `Records: ${history.records.map((record) => `${record.kind.replace(/_/g, ' ')} ${recordValue(record.kind, record.value)} on ${record.day}`).join('; ')}` : 'No records yet.',
      rank?.status === 'ranked' && rank.current ? `Strength rank: ${rank.current.tier} ${rank.current.division}` : '',
    ].filter(Boolean).join('\n');
  }

  private async searchExercises(userId: string, args: Record<string, unknown>): Promise<string> {
    const text = (key: string) => (typeof args[key] === 'string' ? (args[key] as string).trim().slice(0, 40) : '');
    const query = text('query');
    const muscle = text('muscle').toLowerCase();
    const equipment = text('equipment').toLowerCase();
    if (!query && !muscle && !equipment) return 'Give a name, a muscle or equipment.';
    const line = (row: ExerciseListItem) => `ex:${row.id} | ${row.name} | ${row.primaryMuscles.join(', ')} | ${row.equipmentType} | ${row.measure}${row.recent ? ' | they did it lately' : ''}${row.isOwn ? ' | their own' : ''}`;
    const filters = { ...(muscle ? { muscle } : {}), ...(equipment ? { equipment } : {}) };
    // LP-120: several names at once ("bench press; lat pulldown"), the best three for each, so a
    // whole plan is looked up in one call instead of one round per exercise.
    const names = (args['query'] as string ?? '').split(';').map((name) => name.trim().slice(0, 40)).filter((name) => name.length >= 2).slice(0, 15);
    if (names.length > 1) {
      const found = await Promise.all(names.map((name) => this.catalogue.list(userId, { q: name, ...filters, limit: 3 })));
      return names.map((name, at) => `${name}:\n${found[at].length ? found[at].map(line).join('\n') : '(nothing found)'}`).join('\n');
    }
    const rows = await this.catalogue.list(userId, { ...(query ? { q: query } : {}), ...filters, limit: 15 });
    if (!rows.length) return 'Nothing found. Try other words, or fewer filters.';
    return rows.map(line).join('\n');
  }

  private async proposeWorkoutPlan(userId: string, args: Record<string, unknown>, cards: AiCard[]): Promise<string> {
    if (cards.length >= 3) return 'That is enough cards for one answer.';
    const name = typeof args['name'] === 'string' ? args['name'].replace(/\s+/g, ' ').trim().slice(0, PLAN_LIMITS.name) : '';
    if (name.length < 2) return 'No card was made: give the plan a name.';
    const description = typeof args['description'] === 'string' ? args['description'].trim().slice(0, 300) : '';
    const workoutsIn = Array.isArray(args['workouts']) ? args['workouts'].slice(0, Math.min(7, PLAN_LIMITS.workouts)) : [];
    const refs = workoutsIn.flatMap((workout) => (Array.isArray(workout?.exercises) ? workout.exercises : []).map((exercise: { ref?: unknown }) => String(exercise?.ref ?? '')));
    const ids = [...new Set(refs.filter((ref) => /^ex:[0-9a-f]{24}$/.test(ref)).map((ref) => ref.slice(3)))];
    const known = new Map<string, ExerciseListItem>();
    for (const id of ids) {
      const exercise = await this.catalogue.get(userId, id).catch(() => undefined);
      if (exercise) known.set(id, { id: exercise.id, name: exercise.name, primaryMuscles: exercise.primaryMuscles, equipmentType: exercise.equipmentType, measure: exercise.measure, isOwn: false });
    }
    const problems: string[] = [];
    const workouts: AiTrainingPlanCard['plan']['workouts'] = [];
    for (const workout of workoutsIn) {
      const workoutName = typeof workout?.name === 'string' ? workout.name.trim().slice(0, PLAN_LIMITS.name) : '';
      const exercises: AiTrainingPlanCard['plan']['workouts'][number]['exercises'] = [];
      for (const entry of (Array.isArray(workout?.exercises) ? workout.exercises : []).slice(0, Math.min(12, PLAN_LIMITS.exercises))) {
        const ref = String(entry?.ref ?? '');
        const exercise = /^ex:[0-9a-f]{24}$/.test(ref) ? known.get(ref.slice(3)) : undefined;
        if (!exercise) {
          problems.push(`${ref || '(empty)'}: use a ref from search_exercises`);
          continue;
        }
        const rest = Math.round(Number(entry.restSeconds));
        const note = typeof entry.note === 'string' ? entry.note.trim().slice(0, PLAN_LIMITS.note) : '';
        exercises.push({
          exerciseId: exercise.id,
          name: exercise.name,
          ...(Number.isFinite(rest) && rest > 0 ? { restSeconds: Math.min(PLAN_LIMITS.restMax, rest) } : {}),
          ...(note ? { note } : {}),
          targets: proposedTargets({ sets: Number(entry.sets), reps: Number(entry.reps), repsMax: Number(entry.repsMax), seconds: Number(entry.seconds), weightKg: Number(entry.weightKg) }, exercise.measure),
        });
      }
      if (exercises.length) workouts.push({ name: workoutName || `Workout ${workouts.length + 1}`, exercises });
    }
    if (!workouts.length) return `No card was made. ${problems.join('; ') || 'Give at least one workout with exercises.'}`;
    cards.push({ id: randomUUID(), kind: 'trainingPlan', plan: { name, ...(description ? { description } : {}), workouts }, status: 'proposed' });
    return `A card is shown for the plan "${name}": ${workouts.map((workout) => `${workout.name} (${workout.exercises.length} exercises)`).join(', ')}. Nothing is saved until the person taps Save.${problems.length ? ` Left out: ${problems.join('; ')}.` : ''}`;
  }

  private async proposeMealPlan(userId: string, args: Record<string, unknown>, cards: AiCard[]): Promise<string> {
    if (cards.length >= 3) return 'That is enough cards for one answer.';
    const name = typeof args['name'] === 'string' ? args['name'].replace(/\s+/g, ' ').trim().slice(0, MEAL_PLAN_LIMITS.name) : '';
    if (name.length < 2) return 'No card was made: give the plan a name.';
    const description = typeof args['description'] === 'string' ? args['description'].trim().slice(0, 300) : '';
    const daysIn = Array.isArray(args['days']) ? args['days'].slice(0, Math.min(7, MEAL_PLAN_LIMITS.days)) : [];
    const own = await this.nutrition.listFoods(userId);
    const worlds = new Map<string, Awaited<ReturnType<WorldFoodsService['get']>> | undefined>();
    const problems: string[] = [];
    const days: AiMealPlanCard['plan']['days'] = [];
    for (const day of daysIn) {
      const entries: AiMealPlanCard['plan']['days'][number]['entries'] = [];
      for (const meal of (Array.isArray(day?.meals) ? day.meals : []).slice(0, Math.min(20, MEAL_PLAN_LIMITS.entriesPerDay))) {
        const ref = typeof meal?.ref === 'string' ? meal.ref : '';
        const amount = Math.round(Number(meal?.amount));
        const slot = (MEAL_SLOTS as readonly string[]).includes(String(meal?.slot)) ? (meal.slot as MealSlot) : 'uncategorized';
        if (!Number.isFinite(amount) || amount < 1 || amount > 3000) {
          problems.push(`${ref}: the amount must be 1 to 3000`);
          continue;
        }
        let item: AiLogItem | undefined;
        if (ref.startsWith('own:')) {
          const food = own.find((each) => each.id === ref.slice(4));
          if (food) item = { ref: { kind: 'own', foodId: food.id }, name: food.name, amount, unit: food.unit, energyKcal: Math.round((food.energyKcalPer100 * amount) / 100), proteinMg: Math.round((food.proteinMgPer100 * amount) / 100) };
        } else if (ref.startsWith('world:')) {
          const worldId = ref.slice(6);
          if (!worlds.has(worldId)) worlds.set(worldId, await this.world.get(worldId).catch(() => undefined));
          const row = worlds.get(worldId);
          if (row) item = { ref: { kind: 'world', worldId }, name: row.name, amount, unit: row.unit, energyKcal: Math.round((row.energyKcalPer100 * amount) / 100), proteinMg: Math.round(((row.proteinMgPer100 ?? 0) * amount) / 100) };
        }
        if (!item) {
          problems.push(`${ref || '(empty)'}: use a ref from search_foods`);
          continue;
        }
        entries.push({ ...item, slot });
      }
      if (entries.length) days.push({ name: (typeof day?.name === 'string' ? day.name.trim().slice(0, MEAL_PLAN_LIMITS.dayName) : '') || `Day ${days.length + 1}`, entries });
    }
    if (!days.length) return `No card was made. ${problems.join('; ') || 'Give at least one day with foods.'}`;
    cards.push({ id: randomUUID(), kind: 'mealPlan', plan: { name, ...(description ? { description } : {}), days }, status: 'proposed' });
    const perDay = days.map((day) => `${day.name} ${day.entries.reduce((sum, entry) => sum + entry.energyKcal, 0)} kcal`);
    return `A card is shown for the meal plan "${name}": ${perDay.join(', ')}. Nothing is saved until the person taps Save.${problems.length ? ` Left out: ${problems.join('; ')}.` : ''}`;
  }

  /** The person tapped Save on a training plan card: one of their own plans, like the editor saves. */
  async saveTrainingPlan(userId: string, card: AiTrainingPlanCard): Promise<string> {
    const made = await this.plans.create(userId, {
      requestId: randomUUID(),
      name: card.plan.name,
      ...(card.plan.description ? { description: card.plan.description } : {}),
      workouts: card.plan.workouts.map((workout) => ({
        name: workout.name,
        exercises: workout.exercises.map((exercise) => ({
          exerciseId: exercise.exerciseId,
          ...(exercise.restSeconds != null ? { restSeconds: exercise.restSeconds } : {}),
          ...(exercise.note ? { note: exercise.note } : {}),
          targets: exercise.targets,
        })),
      })),
    });
    return made.id;
  }

  /** The person tapped Save on a meal plan card: database foods become theirs, then the plan. */
  async saveMealPlan(userId: string, card: AiMealPlanCard): Promise<string> {
    const added = new Map<string, string>();
    const foodId = async (ref: AiLogItem['ref']): Promise<string> => {
      if (ref.kind === 'own') return ref.foodId;
      if (ref.kind !== 'world') throw new Error('Only foods can be in a meal plan.');
      if (!added.has(ref.worldId)) added.set(ref.worldId, (await this.nutrition.addWorldFood(userId, ref.worldId)).id);
      return added.get(ref.worldId)!;
    };
    const days = [];
    for (const day of card.plan.days) {
      const entries = [];
      for (const entry of day.entries) entries.push({ slot: entry.slot, foodId: await foodId(entry.ref), amount: entry.amount });
      days.push({ name: day.name, entries });
    }
    const made = await this.mealPlans.create(userId, { name: card.plan.name, ...(card.plan.description ? { description: card.plan.description } : {}), days });
    return made.id;
  }
}
