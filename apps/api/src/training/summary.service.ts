import { copyOf, perRequest } from '../common/request-memo';
import { Injectable, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import type { Measure, RecordEntry, TrainingSummary } from '@life-portal/shared-types';
import type { TrainingStreakWithImports } from '@life-portal/shared-domain';
import {
  RECENT_RECORD_DAYS,
  addDays,
  mergeExternalWorkouts,
  recordEntryFor,
  sessionDurationSeconds,
  trainingStreakWithImports,
  weekSummary,
  weekdayOf,
} from '@life-portal/shared-domain';
import { ExternalWorkoutRow } from './external-workouts';
import { PlansService } from './plans.service';
import { TrainingProfileService } from './profile.service';
import { ProgressService } from './progress.service';
import { NOT_IMPORTED, WorkoutExercise, WorkoutSession, WorkoutSet } from './training.schemas';

type SessionRow = WorkoutSession & { _id: unknown };
type ExerciseRow = WorkoutExercise & { _id: unknown };
type SetRow = WorkoutSet & { _id: unknown };

/**
 * The Home card's figures (spec 020 US4, research R11): workouts and time this week, then the
 * newest personal record within 14 days or days since the last workout, and the open session.
 * All derived on read; the arithmetic is `weekSummary` in the domain lib. `today` is the
 * person's day, sent by the browser like every dashboard read.
 */
/** How far back the streak looks: two years of weeks. */
const STREAK_DAYS = 7 * 104;

@Injectable()
export class TrainingSummaryService {
  constructor(
    @InjectModel(WorkoutSession.name) private readonly sessions: Model<WorkoutSession>,
    @InjectModel(WorkoutExercise.name) private readonly workoutExercises: Model<WorkoutExercise>,
    @InjectModel(WorkoutSet.name) private readonly sets: Model<WorkoutSet>,
    private readonly progress: ProgressService,
    private readonly profiles: TrainingProfileService,
    @Optional() private readonly plans?: PlansService,
    /** LP-153: other apps' workouts, counted beside ours. */
    @Optional() @InjectModel(ExternalWorkoutRow.name) private readonly external?: Model<ExternalWorkoutRow>,
  ) {}

  /**
   * The training streak (LP-273, `trainingStreak`): finished workouts of the last two years and
   * other apps' workouts (LP-153). LP-291 (owner, 2026-12-09): workouts
   * imported from a previous app count too, the part they make up said apart
   * (`trainingStreakWithImports`). A portal shows the same streak (owner, 2026-12-12).
   */
  async ownStreak(userId: string, today: string): Promise<TrainingStreakWithImports> {
    // LP-325: Home's card and the portal's both ask; one read per GET request.
    return copyOf(await perRequest(`training-streak:${userId}:${today}`, () => this.readOwnStreak(userId, today)));
  }

  private async readOwnStreak(userId: string, today: string): Promise<TrainingStreakWithImports> {
    const since = addDays(today, -STREAK_DAYS);
    const [ours, theirs] = await Promise.all([
      this.sessions.find({ userId, status: 'finished', day: { $gte: since, $lte: today } }).select('day imported').lean<{ day: string; imported?: unknown }[]>(),
      this.external ? this.external.find({ userId, day: { $gte: since, $lte: today } }).select('day').lean<{ day: string }[]>() : [],
    ]);
    const here = [...ours.filter((row) => !row.imported), ...theirs].map((row) => row.day);
    return trainingStreakWithImports(here, ours.filter((row) => row.imported).map((row) => row.day), today);
  }

  /** LP-153: other apps' workouts this week that are not one of ours (merged ones count as ours). */
  private async otherThisWeek(userId: string, today: string, ours: SessionRow[]): Promise<number> {
    if (!this.external) return 0;
    const monday = addDays(today, -((weekdayOf(today) + 6) % 7));
    const rows = await this.external
      .find({ userId, day: { $gte: monday, $lte: today } })
      .select('startedAt endedAt')
      .lean<{ startedAt: Date; endedAt: Date }[]>();
    if (!rows.length) return 0;
    const sessions = ours.map((row) => ({
      id: String((row as SessionRow & { _id: unknown })._id),
      startedAt: row.startedAt.toISOString(),
      // A workout still open runs until now: the Watch recording it alongside is the usual case.
      endedAt: (row.endedAt ?? new Date()).toISOString(),
    }));
    const externals = rows.map((row) => ({ startedAt: row.startedAt.toISOString(), endedAt: row.endedAt.toISOString() }));
    return mergeExternalWorkouts(sessions, externals).standalone.length;
  }

  /**
   * `withoutImports` (LP-303): what a portal shows other people. Imported workouts leave
   * this week's count and minutes, the last workout and the records; the streak alone keeps them
   * (LP-291, owner 2026-12-12).
   */
  async summary(userId: string, today: string, options: { withoutImports?: boolean } = {}): Promise<TrainingSummary> {
    // 14 days covers this week (at most 7) and the record window.
    const since = addDays(today, -(RECENT_RECORD_DAYS - 1));
    const own = options.withoutImports ? NOT_IMPORTED : {};
    const [recent, last, open, profile] = await Promise.all([
      this.sessions.find({ userId, day: { $gte: since }, ...own }).lean<SessionRow[]>(),
      this.sessions.findOne({ userId, day: { $lte: today }, ...own }).sort({ day: -1, startedAt: -1 }).lean<SessionRow>(),
      this.sessions.findOne({ userId, status: 'open' }).lean<SessionRow>(),
      this.profiles.read(userId),
    ]);
    const byId = new Map<string, SessionRow>();
    for (const row of [...recent, last, open]) if (row) byId.set(String(row._id), row);
    const ids = [...byId.keys()];
    const [setRows, exerciseRows] = ids.length
      ? await Promise.all([
          this.sets.find({ userId, sessionId: { $in: ids } }).select('sessionId loggedAt').lean<SetRow[]>(),
          this.workoutExercises
            .find({ userId, sessionId: { $in: recent.map((row) => String(row._id)) } })
            .select('exerciseId snapshot')
            .lean<ExerciseRow[]>(),
        ])
      : [[], []];
    const lastSetAt = new Map<string, number>();
    for (const row of setRows) {
      const at = row.loggedAt.getTime();
      if (at > (lastSetAt.get(row.sessionId) ?? 0)) lastSetAt.set(row.sessionId, at);
    }
    const sessions = [...byId.entries()].map(([id, row]) => {
      const lastAt = lastSetAt.get(id);
      return {
        id,
        day: row.day,
        status: row.status as 'open' | 'finished',
        durationSeconds: sessionDurationSeconds({
          startedAt: row.startedAt.toISOString(),
          endedAt: row.endedAt?.toISOString(),
          lastSetAt: lastAt === undefined ? undefined : new Date(lastAt).toISOString(),
        }),
      };
    });
    // With a workout open, Play resumes it, so the plan's next workout is not needed.
    const [records, nextPlanWorkout] = await Promise.all([
      this.recentRecords(userId, exerciseRows, since, today, options.withoutImports ? new Set(recent.map((row) => String(row._id))) : undefined),
      open ? undefined : this.plans?.nextUp(userId, today),
    ]);
    const [other, streak] = await Promise.all([this.otherThisWeek(userId, today, recent), this.ownStreak(userId, today)]);
    return {
      ...weekSummary({ sessions, records, today }),
      ...(other ? { otherWorkoutsThisWeek: other } : {}),
      streak,
      weightUnit: profile.weightUnit,
      ...(nextPlanWorkout ? { nextPlanWorkout } : {}),
    };
  }

  /**
   * Records **set** (marked) in the window, for exercises done in it. Only those exercises' full
   * histories are loaded, because a mark depends on every earlier set. With `onlySessions`, only
   * sets logged in those sessions are reported (LP-311: a portal never shows a record set in a
   * workout imported from another app, though the import still counts as earlier history).
   */
  async recentRecords(
    userId: string,
    exerciseRows: ExerciseRow[],
    since: string,
    today: string,
    onlySessions?: ReadonlySet<string>,
  ): Promise<(RecordEntry & { exerciseName: string })[]> {
    const wanted = new Map<string, { exerciseId: string; measure: Measure; name: string }>();
    for (const row of exerciseRows) {
      const measure = row.snapshot.measure as Measure;
      wanted.set(`${row.exerciseId}:${measure}`, { exerciseId: row.exerciseId, measure, name: row.snapshot.name });
    }
    if (!wanted.size) return [];
    const loaded = await this.progress.load(userId, [...wanted.values()]);
    // One group per marked set, in done order. A set can hold several records at once (a new
    // heaviest is usually a new 1RM too); its kinds stay in `RECORD_KINDS` order, so the card
    // names the plainest one — "heaviest" before an estimate.
    const bySet: { day: string; at: number; entries: (RecordEntry & { exerciseName: string })[] }[] = [];
    for (const [key, item] of wanted) {
      const progress = loaded.get(key);
      if (!progress) continue;
      for (const set of progress.sets) {
        if (set.day < since || set.day > today) continue;
        if (onlySessions && !onlySessions.has(set.sessionId)) continue;
        const entries = (progress.marks.get(set.id) ?? []).flatMap((kind) => {
          const entry = recordEntryFor(kind, progress.measure, set);
          return entry ? [{ ...entry, exerciseName: item.name }] : [];
        });
        if (entries.length) bySet.push({ day: set.day, at: progress.rows.get(set.id)?.loggedAt.getTime() ?? 0, entries });
      }
    }
    // Latest set first across every exercise (LP-326): by day, then by when it was logged, so a
    // list cut to its first few always keeps the newest records. Reversing first keeps the done
    // order, newest first, for sets that tie on both.
    return bySet
      .reverse()
      .sort((a, b) => b.day.localeCompare(a.day) || b.at - a.at)
      .flatMap((group) => group.entries);
  }
}
