import { pausesOf } from './sessions.service';
import { Injectable, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import type { PortalTraining } from '@life-portal/shared-types';
import { RECORD_LABELS, addDays, formatRecordValue, portalTrainingWeek, sessionDurationSeconds, trainingStreak, type TrainingStreak } from '@life-portal/shared-domain';
import { CatalogueService } from './catalogue.service';
import { TrainingLevelService } from './level.service';
import { TrainingProfileService } from './profile.service';
import { TrainingRankService } from './rank.service';
import { TrainingSummaryService } from './summary.service';
import { SessionsService } from './sessions.service';
import { WorkoutExercise, WorkoutSession , NOT_IMPORTED } from './training.schemas';
import { ExternalWorkoutRow } from './external-workouts';

type SessionRow = WorkoutSession & { _id: unknown };
const RECORD_DAYS = 60;
const RECENT_WORKOUTS = 20;
const STREAK_DAYS = 7 * 104;

/**
 * Spec 046: Training on a portal, part by part behind the owner's own switches (workouts,
 * records, level, ranks). The caller checks the module's audience. Body weight never appears:
 * records that depend on a weigh-in are left out, and ranks are shown as their tier only.
 */
@Injectable()
export class TrainingPortalService {
  constructor(
    @InjectModel(WorkoutSession.name) private readonly sessions: Model<WorkoutSession>,
    @InjectModel(WorkoutExercise.name) private readonly workoutExercises: Model<WorkoutExercise>,
    private readonly profiles: TrainingProfileService,
    private readonly summary: TrainingSummaryService,
    private readonly levels: TrainingLevelService,
    private readonly ranks: TrainingRankService,
    private readonly catalogue: CatalogueService,
    private readonly history: SessionsService,
    /** LP-153: other apps' workouts keep the week streak going; nothing else of them is shown. */
    @Optional() @InjectModel(ExternalWorkoutRow.name) private readonly external?: Model<ExternalWorkoutRow>,
  ) {}

  /** Which parts the owner shares, for Home's card on the portal. */
  async shares(userId: string): Promise<{ workouts: boolean; records: boolean }> {
    const profile = await this.profiles.read(userId);
    return { workouts: profile.shareWorkouts, records: profile.shareRecords };
  }

  /** The days other apps recorded a workout, for the streak only (LP-153). */
  private async externalDays(userId: string, today: string): Promise<string[]> {
    if (!this.external) return [];
    const rows = await this.external.find({ userId, day: { $gte: addDays(today, -STREAK_DAYS), $lte: today } }).select('day').lean<{ day: string }[]>();
    return rows.map((row) => row.day);
  }

  /** Spec 057: finished workouts per day from `from` to `to` (a challenge counts them). */
  async workoutsPerDay(userId: string, from: string, to: string): Promise<Map<string, number>> {
    const rows = await this.sessions
      .find({ userId, status: 'finished', day: { $gte: from, $lte: to }, ...NOT_IMPORTED })
      .select('day')
      .lean<{ day: string }[]>();
    const out = new Map<string, number>();
    for (const row of rows) out.set(row.day, (out.get(row.day) ?? 0) + 1);
    return out;
  }

  /** LP-143: weeks in a row with a workout (ours or another app's), for the phone's widget. */
  async weekStreak(userId: string, today: string): Promise<number> {
    return (await this.streak(userId, today)).weeks;
  }

  /** LP-273: the training streak, weeks and days trained in it. */
  async streak(userId: string, today: string): Promise<TrainingStreak> {
    const rows = await this.sessions
      .find({ userId, status: 'finished', day: { $gte: addDays(today, -STREAK_DAYS), $lte: today }, ...NOT_IMPORTED })
      .select('day')
      .lean<{ day: string }[]>();
    return trainingStreak([...rows.map((row) => row.day), ...(await this.externalDays(userId, today))], today);
  }

  async portal(userId: string, today: string): Promise<PortalTraining | undefined> {
    const profile = await this.profiles.read(userId);
    if (!profile.shareWorkouts && !profile.shareRecords && !profile.shareLevel && !profile.shareRanks) return undefined;
    const out: PortalTraining = { weightUnit: profile.weightUnit };
    if (profile.shareWorkouts) {
      const rows = await this.sessions
        .find({ userId, status: 'finished', day: { $gte: addDays(today, -STREAK_DAYS), $lte: today }, ...NOT_IMPORTED })
        .sort({ day: -1, startedAt: -1 })
        .select('day startedAt endedAt plan pauses')
        .lean<SessionRow[]>();
      const timed = rows.map((row) => ({
        day: row.day,
        name: row.plan?.workoutName ?? 'Workout',
        durationSeconds: sessionDurationSeconds({ startedAt: row.startedAt.toISOString(), endedAt: row.endedAt?.toISOString(), pauses: pausesOf(row) }),
      }));
      const [week, history] = await Promise.all([this.summary.summary(userId, today, { withoutImports: true }), this.history.list(userId)]);
      out.workouts = {
        thisWeek: week.workoutsThisWeek,
        minutesThisWeek: Math.round(week.secondsThisWeek / 60),
        ...(({ weeks, days }) => ({ streakWeeks: weeks, streakDays: days }))(
          trainingStreak([...timed.map((row) => row.day), ...(await this.externalDays(userId, today))], today),
        ),
        days: portalTrainingWeek(today, timed),
        // As History lists them: finished only, no ids (nothing on a portal opens a workout yet),
        // and never the workout's photo (LP-116): that is the person's own, shared only by posting.
        // Never a workout imported from another app either (LP-307, spec 060 FR-007).
        recent: history.sessions
          .filter((row) => row.status === 'finished' && !row.importedFrom)
          .slice(0, RECENT_WORKOUTS)
          .map(({ id: _id, startedAt: _start, endedAt: _end, photo: _photo, importedFrom: _from, ...row }) => row),
        summary: {
          workoutsThisWeek: week.workoutsThisWeek,
          secondsThisWeek: week.secondsThisWeek,
          weightUnit: week.weightUnit,
          ...(week.daysSinceLast !== undefined ? { daysSinceLast: week.daysSinceLast } : {}),
          ...(profile.shareRecords && week.latestRecord && !week.latestRecord.bodyWeightDay ? { latestRecord: week.latestRecord } : {}),
        },
      };
    }
    if (profile.shareRecords) {
      const since = addDays(today, -(RECORD_DAYS - 1));
      // Never a record set in a workout imported from another app (LP-311, spec 060 FR-007).
      const recent = await this.sessions.find({ userId, day: { $gte: since, $lte: today }, ...NOT_IMPORTED }).select('_id').lean();
      const exercises = recent.length
        ? await this.workoutExercises.find({ userId, sessionId: { $in: recent.map((row) => String(row._id)) } }).select('exerciseId snapshot').lean()
        : [];
      const records = await this.summary.recentRecords(userId, exercises as never, since, today, new Set(recent.map((row) => String(row._id))));
      const seen = new Set<string>();
      out.records = records
        // Never a record that rests on a weigh-in: that would show body weight.
        .filter((record) => !record.bodyWeightDay)
        .filter((record) => (seen.has(record.setId) ? false : !!seen.add(record.setId)))
        .slice(0, 5)
        .map((record) => ({ exerciseName: record.exerciseName, label: RECORD_LABELS[record.kind], value: formatRecordValue(record, profile.weightUnit), day: record.day }));
    }
    if (profile.shareLevel) {
      const level = await this.levels.level(userId, today).catch(() => undefined);
      if (level) out.level = { level: level.level, xpIntoLevel: level.xpIntoLevel, xpForLevel: level.xpForLevel };
    }
    if (profile.shareRanks) {
      const badges = await this.ranks.badges(userId, today).catch(() => []);
      if (badges.length) {
        const names = new Map((await this.catalogue.publishable(userId, badges.map((badge) => badge.exerciseId))).map((row) => [String(row._id), row.name]));
        out.ranks = badges
          .map((badge) => ({ exerciseName: names.get(badge.exerciseId) ?? 'Exercise', tier: badge.tier, division: badge.division, current: badge.status === 'ranked' }))
          .slice(0, 12);
      }
    }
    return out;
  }
}
