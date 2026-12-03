import { BadRequestException, Body, Controller, Delete, forwardRef, Get, Inject, Injectable, Post } from '@nestjs/common';
import { InjectModel, Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsISO8601,
  IsNumber,
  IsOptional,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { addDays } from '@life-portal/shared-domain';
import type { HealthSample } from '@life-portal/shared-types';
import { CurrentUser } from '../auth/current-user.decorator';
import { RequireModule } from '../access/access.module';
import { NutritionService } from './nutrition.service';
/**
 * One Health connection per account (LP-132: the iPhone app reading Apple Health; until then a
 * Shortcut, retired). Old rows may still carry the Shortcut's ticket fields; nothing reads them.
 */
@Schema({ collection: 'nutrition_health', timestamps: true })
export class HealthConnection {
  @Prop({ required: true, unique: true }) userId!: string;
  @Prop({ default: false }) paired!: boolean;
  /** The last upload with data in it. */
  @Prop() lastSync?: string;
  @Prop() lastUploadAt?: string;
  @Prop() lastReceivedCount?: number;
}
@Schema({ collection: 'nutrition_health_days' })
export class HealthDay {
  @Prop({ required: true }) connectionId!: string;
  @Prop({ required: true }) userId!: string;
  @Prop({ required: true }) day!: string;
  @Prop({ type: [Object], default: [] }) samples!: HealthSample[];
}
export const HealthDaySchema = SchemaFactory.createForClass(HealthDay);
HealthDaySchema.index({ userId: 1, connectionId: 1, day: 1 }, { unique: true });
export const HealthConnectionSchema =
  SchemaFactory.createForClass(HealthConnection);
/** LP-132: one hour's total of steps or active energy, as the iPhone app reads it from HealthKit. */
class HourDto {
  @IsIn(['activeEnergy', 'steps']) type!: HealthSample['type'];
  @IsISO8601({ strict: true }) start!: string;
  @IsISO8601({ strict: true }) end!: string;
  @Type(() => Number) @IsNumber() @Min(0) @Max(1_000_000) value!: number;
}

/** LP-132: a body weight reading, already reduced to one per day (the day's latest). */
class WeightDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/) day!: string;
  @Type(() => Number) @IsInt() @Min(20_000) @Max(400_000) weightGrams!: number;
}

/** At most a month of hours for both kinds, and a year of daily weights. */
export const HEALTH_MAX_HOURS = 2 * 24 * 31;
export class NativeHealthUploadDto {
  @IsArray() @ArrayMaxSize(HEALTH_MAX_HOURS) @ValidateNested({ each: true }) @Type(() => HourDto)
  hours!: HourDto[];
  @IsOptional() @IsArray() @ArrayMaxSize(366) @ValidateNested({ each: true }) @Type(() => WeightDto)
  weights?: WeightDto[];
}

/** The source name hourly totals are stored under: HealthKit has already merged phone and Watch. */
export const APPLE_HEALTH_SOURCE = 'Apple Health';

/**
 * Health data for food targets (spec 010; LP-132). The iPhone app reads Apple Health and posts
 * hourly totals and weights with the person's own session (`POST /nutrition/health/native`).
 * Each hour is one sample with a fixed id (`type:start`), so sending an hour again replaces it.
 * Samples are kept per day in `nutrition_health_days` (the activity chart and targets read them);
 * weights become weigh-ins (`NutritionService.importWeighIns`).
 */
@Injectable()
export class HealthService {
  constructor(
    @InjectModel(HealthConnection.name)
    private readonly model: Model<HealthConnection>,
    @InjectModel(HealthDay.name) private readonly days: Model<HealthDay>,
  ) {}

  async status(userId: string) {
    const row = await this.model.findOne({ userId }).lean();
    return {
      paired: row?.paired ?? false,
      lastSync: row?.lastSync,
      lastUploadAt: row?.lastUploadAt,
      lastReceivedCount: row?.lastReceivedCount,
    };
  }

  async data(userId: string, day: string) {
    const connection = await this.model.findOne({ userId, paired: true }).lean();
    if (!connection) return null;
    const days = await this.days
      .find({
        userId,
        connectionId: String(connection._id),
        day: { $gte: addDays(day, -4), $lte: addDays(day, 1) },
      })
      .lean();
    return {
      lastSync: connection.lastSync,
      samples: days.flatMap((d) => d.samples),
    };
  }

  /** Disconnect: the connection and every imported sample go (weigh-ins stay: they are the person's). */
  async revoke(userId: string) {
    await this.model.deleteOne({ userId });
    await this.days.deleteMany({ userId });
    return { paired: false };
  }

  /** Stores the hours the app read. Connecting is implicit: the first upload pairs. */
  async storeHours(userId: string, hours: HourDto[]) {
    const now = Date.now();
    const samples: HealthSample[] = hours.map((hour) => {
      const start = Date.parse(hour.start);
      const end = Date.parse(hour.end);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end < start || start > now + 60_000) {
        throw new BadRequestException('Each hour needs a valid start and end, not in the future.');
      }
      const startIso = new Date(start).toISOString();
      return { id: `${hour.type}:${startIso}`, type: hour.type, source: APPLE_HEALTH_SOURCE, start: startIso, end: new Date(end).toISOString(), value: hour.value };
    });
    const connection = await this.model.findOneAndUpdate(
      { userId },
      { $set: { paired: true } },
      { upsert: true, new: true },
    );
    const connectionId = String(connection._id);
    await this.storeSamples(userId, connectionId, samples);
    const receivedAt = new Date().toISOString();
    await this.model.updateOne(
      { _id: connection._id },
      { $set: { lastUploadAt: receivedAt, lastReceivedCount: samples.length, ...(samples.length ? { lastSync: receivedAt } : {}) } },
    );
    return { received: samples.length };
  }

  /** Merges samples into their days by identity (`type:source:id`): an hour sent again replaces itself. */
  private async storeSamples(userId: string, connectionId: string, rows: HealthSample[]) {
    const groups = new Map<string, HealthSample[]>();
    for (const row of rows) {
      const day = row.start.slice(0, 10);
      groups.set(day, [...(groups.get(day) ?? []), row]);
    }
    for (const [day, samples] of groups) {
      const identities = samples.map((s) => `${s.type}:${s.source}:${s.id}`);
      await this.days.updateOne(
        { userId, connectionId, day },
        [
          {
            $set: {
              connectionId: { $literal: connectionId },
              userId: { $literal: userId },
              day: { $literal: day },
              samples: {
                $concatArrays: [
                  {
                    $filter: {
                      input: { $ifNull: ['$samples', []] },
                      as: 's',
                      cond: { $not: [{ $in: [{ $concat: ['$$s.type', ':', '$$s.source', ':', '$$s.id'] }, identities] }] },
                    },
                  },
                  { $literal: samples },
                ],
              },
            },
          },
        ],
        { upsert: true, updatePipeline: true },
      );
    }
  }
}

@RequireModule('nutrition')
@Controller('nutrition/health')
export class HealthController {
  constructor(
    private readonly health: HealthService,
    @Inject(forwardRef(() => NutritionService)) private readonly nutrition: NutritionService,
  ) {}

  @Get() status(@CurrentUser('userId') userId: string) {
    return this.health.status(userId);
  }

  @Delete() revoke(@CurrentUser('userId') userId: string) {
    return this.health.revoke(userId);
  }

  /** LP-132: what the iPhone app read from Apple Health since its last upload. */
  @Post('native')
  async native(@CurrentUser('userId') userId: string, @Body() dto: NativeHealthUploadDto) {
    const { received } = await this.health.storeHours(userId, dto.hours);
    const weighIns = dto.weights?.length ? await this.nutrition.importWeighIns(userId, 'appleHealth', dto.weights) : 0;
    return { received, weighIns };
  }
}
