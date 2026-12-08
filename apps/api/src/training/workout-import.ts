import { BadRequestException, Body, Controller, Injectable, Post } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import type { Model } from 'mongoose';
import type { Measure, WorkoutImportMatch, WorkoutImportResult } from '@life-portal/shared-types';
import { WORKOUT_IMPORT_SOURCES, fitImportedSet, isValidRpe, rankImportMatches, type WorkoutImportSource } from '@life-portal/shared-domain';
import { RequireModule } from '../access/access.module';
import { CurrentUser } from '../auth/current-user.decorator';
import { CatalogueService } from './catalogue.service';
import { WorkoutExercise, WorkoutSession, WorkoutSet } from './training.schemas';

/** Workouts in one request; the web sends a long history in batches of this size. */
export const IMPORT_BATCH = 50;

class ImportSetDto {
  @IsOptional() @IsInt() @Min(1) @Max(1000) reps?: number;
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000) weightGrams?: number;
  @IsOptional() @IsInt() @Min(1) @Max(86_400) durationSeconds?: number;
  @IsOptional() @IsInt() @Min(1) @Max(1_000_000) distanceMeters?: number;
  @IsOptional() @IsNumber() rpe?: number;
  @IsOptional() @IsBoolean() warmup?: boolean;
}
class ImportExerciseDto {
  @IsString() @MaxLength(40) exerciseId!: string;
  @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => ImportSetDto) sets!: ImportSetDto[];
  /** LP-270: the other app named it assisted ("Assisted Pull Ups"), so its weight is help, not load. */
  @IsOptional() @IsBoolean() assisted?: boolean;
}
class ImportWorkoutDto {
  /** The local start as written in the file, `YYYY-MM-DD HH:MM:SS`: also what makes it repeatable. */
  @Matches(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/) start!: string;
  @IsOptional() @IsString() @MaxLength(80) name?: string;
  @IsOptional() @IsInt() @Min(1) @Max(86_400) durationSeconds?: number;
  @IsArray() @ArrayMaxSize(60) @ValidateNested({ each: true }) @Type(() => ImportExerciseDto) exercises!: ImportExerciseDto[];
}
export class WorkoutImportDto {
  @IsIn(WORKOUT_IMPORT_SOURCES) source!: WorkoutImportSource;
  /** `Date.getTimezoneOffset()` on the device: minutes to add to local time for UTC. */
  @Type(() => Number) @IsInt() @Min(-840) @Max(840) tzOffsetMinutes!: number;
  @IsArray() @ArrayMaxSize(IMPORT_BATCH) @ValidateNested({ each: true }) @Type(() => ImportWorkoutDto) workouts!: ImportWorkoutDto[];
}
export class WorkoutImportMatchDto {
  @IsArray() @ArrayMaxSize(300) @IsString({ each: true }) @MaxLength(120, { each: true }) names!: string[];
}

/**
 * Spec 060, slice 1: workouts from another app's export. The web reads the file on the device
 * (`parseWorkoutFile`), asks which of our exercises each name is (`match`), and sends the
 * workouts in batches; the file itself never reaches the server. Each workout is finished and
 * marked `imported`, so it is the person's history and records but never compared or shown to
 * others (`NOT_IMPORTED`). Its `requestId` is the source and start, so importing the same file
 * again adds nothing. Snapshots are built here from the exercise, as for any workout.
 */
@Injectable()
export class WorkoutImportService {
  constructor(
    @InjectModel(WorkoutSession.name) private readonly sessions: Model<WorkoutSession>,
    @InjectModel(WorkoutExercise.name) private readonly exercises: Model<WorkoutExercise>,
    @InjectModel(WorkoutSet.name) private readonly sets: Model<WorkoutSet>,
    private readonly catalogue: CatalogueService,
  ) {}

  async match(userId: string, names: string[]): Promise<WorkoutImportMatch[]> {
    const candidates = await this.catalogue.forMatching(userId);
    return [...new Set(names.map((each) => each.trim()).filter(Boolean))].map((name) => ({
      name,
      // Own exercises first among equals: one made by an earlier import is the same exercise.
      suggestions: rankImportMatches(name, [...candidates].sort((x, y) => Number(y.isOwn) - Number(x.isOwn))).map((row) => ({ id: row.id, name: row.name, isOwn: row.isOwn, measure: row.measure })),
    }));
  }

  async importBatch(userId: string, input: WorkoutImportDto): Promise<WorkoutImportResult> {
    const result: WorkoutImportResult = { created: 0, skipped: 0, sets: 0 };
    const known = new Map<string, { name: string; equipmentType: string; measure: string; primaryMuscles: string[] }>();
    const exerciseOf = async (id: string) => {
      const cached = known.get(id);
      if (cached) return cached;
      const row = await this.catalogue.readable(userId, id);
      const exercise = { name: row.name, equipmentType: row.equipmentType, measure: row.measure, primaryMuscles: row.primaryMuscles };
      known.set(id, exercise);
      return exercise;
    };
    for (const workout of input.workouts) {
      const requestId = `import:${input.source}:${workout.start}`;
      if (await this.sessions.exists({ userId, requestId })) {
        result.skipped++;
        continue;
      }
      const startedAt = new Date(Date.parse(`${workout.start.replace(' ', 'T')}Z`) + input.tzOffsetMinutes * 60_000);
      if (Number.isNaN(startedAt.getTime()) || startedAt.getTime() > Date.now() + 86_400_000) throw new BadRequestException('A workout in the file has an impossible date.');
      const endedAt = new Date(startedAt.getTime() + (workout.durationSeconds ?? 3600) * 1000);
      // Every exercise is checked before anything is written, so a bad id writes nothing.
      const exercises = await Promise.all(workout.exercises.map(async (each) => ({ ...each, exercise: await exerciseOf(each.exerciseId) })));
      const session = await this.sessions.create({
        userId,
        requestId,
        day: workout.start.slice(0, 10),
        status: 'finished',
        startedAt,
        endedAt,
        imported: { source: input.source },
        ...(workout.name ? { notes: workout.name } : {}),
      });
      const sessionId = String(session._id);
      let at = startedAt.getTime();
      const step = Math.max(30_000, Math.floor((endedAt.getTime() - startedAt.getTime()) / Math.max(1, exercises.reduce((n, e) => n + e.sets.length, 0))));
      for (const [index, each] of exercises.entries()) {
        const row = await this.exercises.create({
          userId,
          sessionId,
          requestId: `${requestId}:e${index}`,
          order: index,
          exerciseId: each.exerciseId,
          snapshot: { name: each.exercise.name, equipmentType: each.exercise.equipmentType, measure: each.exercise.measure, primaryMuscles: each.exercise.primaryMuscles },
        });
        const sets = each.sets
          .map((set) => ({ set, values: fitImportedSet(each.exercise.measure as Measure, set, { assisted: each.assisted }) }))
          .filter((item): item is { set: ImportSetDto; values: NonNullable<ReturnType<typeof fitImportedSet>> } => item.values !== null)
          .map(({ set, values }, order) => {
            at += step;
            return {
              userId,
              sessionId,
              workoutExerciseId: String(row._id),
              exerciseId: each.exerciseId,
              requestId: `${requestId}:e${index}:s${order}`,
              order,
              type: set.warmup ? 'warmup' : 'working',
              ...values,
              ...(set.rpe !== undefined && isValidRpe(set.rpe) ? { rpe: set.rpe } : {}),
              loggedAt: new Date(Math.min(at, endedAt.getTime())),
            };
          });
        if (sets.length) await this.sets.insertMany(sets);
        result.sets += sets.length;
      }
      result.created++;
    }
    return result;
  }
}

/** Closed to pages (no `@ForPages`): a page has no workouts. */
@RequireModule('training')
@Controller('training/import')
export class WorkoutImportController {
  constructor(private readonly imports: WorkoutImportService) {}
  @Post('match') match(@CurrentUser('userId') userId: string, @Body() dto: WorkoutImportMatchDto) {
    return this.imports.match(userId, dto.names);
  }
  @Post() import(@CurrentUser('userId') userId: string, @Body() dto: WorkoutImportDto) {
    return this.imports.importBatch(userId, dto);
  }
}
