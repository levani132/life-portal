import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Header, HttpCode, Injectable, Logger, NotFoundException, Param, Patch, Post, Put, Query, ServiceUnavailableException } from '@nestjs/common';
import { InjectModel, Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { ArrayMaxSize, IsArray, IsIn, IsMongoId, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { isValidObjectId, Types, type Model } from 'mongoose';
import { PROGRESS_ANGLES, PROGRESS_ANGLES_MAX, type ProgressAngle, type ProgressPhoto, type ProgressPhotosView } from '@life-portal/shared-types';
import { cleanJpeg } from '@life-portal/shared-domain';
import { RequireModule } from '../access/access.module';
import { CurrentUser } from '../auth/current-user.decorator';
import { Today } from '../common/today';
import { AiCoreService } from '../ai/ai-core';
import { StorageService } from '../storage/storage.module';

type PhotoFile = { key: string; width: number; height: number };

/**
 * Spec 055: a progress photo. Private: only its owner reads it, through links signed per read.
 * `angle` absent is the free single slot (or a photo from before Plus).
 */
@Schema({ collection: 'progress_photos', timestamps: true, versionKey: false })
export class ProgressPhotoRow {
  @Prop({ required: true, index: true }) userId!: string;
  @Prop({ required: true }) day!: string;
  @Prop({ type: String, enum: PROGRESS_ANGLES }) angle?: ProgressAngle;
  @Prop() sessionId?: string;
  @Prop({ type: Object, required: true }) photo!: PhotoFile;
  @Prop({ type: Object }) thumb?: PhotoFile;
  createdAt!: Date;
}
export const ProgressPhotoSchema = SchemaFactory.createForClass(ProgressPhotoRow);
ProgressPhotoSchema.index({ userId: 1, day: -1, _id: -1 });
ProgressPhotoSchema.index({ userId: 1, angle: 1, day: -1 });

/** Spec 055: whether the person agreed to body photos being kept, and the angles they use. */
@Schema({ collection: 'progress_settings', timestamps: true, versionKey: false })
export class ProgressSettingsRow {
  @Prop({ required: true, unique: true }) userId!: string;
  @Prop() consentAt?: string;
  @Prop({ type: [String], default: [] }) angles!: ProgressAngle[];
}
export const ProgressSettingsSchema = SchemaFactory.createForClass(ProgressSettingsRow);

export const PROGRESS_MODELS = [
  { name: ProgressPhotoRow.name, schema: ProgressPhotoSchema },
  { name: ProgressSettingsRow.name, schema: ProgressSettingsSchema },
];

const PAGE = 60;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
type Row = ProgressPhotoRow & { _id: Types.ObjectId };

@Injectable()
export class ProgressPhotosService {
  private readonly logger = new Logger(ProgressPhotosService.name);

  constructor(
    @InjectModel(ProgressPhotoRow.name) private readonly photos: Model<ProgressPhotoRow>,
    @InjectModel(ProgressSettingsRow.name) private readonly settings: Model<ProgressSettingsRow>,
    private readonly storage: StorageService,
    private readonly ai: AiCoreService,
  ) {}

  /** Plus, or its free week: angles are a Plus feature (spec 055). */
  async isPlus(userId: string, today: string): Promise<boolean> {
    const tier = await this.ai.tierOf(userId, today);
    return tier === 'plus' || tier === 'trial';
  }

  async view(userId: string, today: string, options: { angle?: string; before?: string; summary?: string } = {}): Promise<ProgressPhotosView> {
    const [settings, plus] = await Promise.all([this.settings.findOne({ userId }).lean(), this.isPlus(userId, today)]);
    const filter: Record<string, unknown> = { userId };
    if (options.angle === 'none') filter['angle'] = { $exists: false };
    else if (options.angle && (PROGRESS_ANGLES as readonly string[]).includes(options.angle)) filter['angle'] = options.angle;
    if (options.before && isValidObjectId(options.before)) filter['_id'] = { $lt: new Types.ObjectId(options.before) };
    // `summary`: what the finish sheet needs (consent, Plus, angles), without the photos.
    const [rows, unassigned] = await Promise.all([
      options.summary === '1' ? Promise.resolve([] as Row[]) : this.photos.find(filter).sort({ day: -1, _id: -1 }).limit(PAGE + 1).lean<Row[]>(),
      this.photos.countDocuments({ userId, angle: { $exists: false } }),
    ]);
    const page = rows.slice(0, PAGE);
    return {
      consented: !!settings?.consentAt,
      plus,
      angles: settings?.angles ?? [],
      unassigned,
      photos: await Promise.all(page.map((row) => this.serialize(row, false))),
      ...(rows.length > PAGE ? { nextCursor: String(page[page.length - 1]._id) } : {}),
    };
  }

  async one(userId: string, id: string): Promise<ProgressPhoto> {
    return this.serialize(await this.own(userId, id), true);
  }

  async consent(userId: string): Promise<void> {
    await this.settings.updateOne({ userId }, { $set: { consentAt: new Date().toISOString() } }, { upsert: true });
  }

  /** The angles in use, in order. Plus only; removing an angle keeps its photos. */
  async setAngles(userId: string, today: string, angles: ProgressAngle[]): Promise<ProgressAngle[]> {
    if (!(await this.isPlus(userId, today))) throw new ForbiddenException({ code: 'PLUS_REQUIRED', message: 'Choosing angles is part of Plus.' });
    const clean = [...new Set(angles.filter((angle) => (PROGRESS_ANGLES as readonly string[]).includes(angle)))].slice(0, PROGRESS_ANGLES_MAX);
    await this.settings.updateOne({ userId }, { $set: { angles: clean } }, { upsert: true });
    return clean;
  }

  /**
   * Puts a photo in a day's slot: the free slot (no angle) or, in Plus, an angle's. A slot holds
   * one photo; a new one replaces it and its files are deleted.
   */
  async put(userId: string, today: string, input: { day: string; angle?: ProgressAngle; sessionId?: string; photo: string; thumb?: string }): Promise<ProgressPhoto> {
    if (!this.storage.configured) throw new ServiceUnavailableException({ code: 'NO_STORAGE', message: 'Photos cannot be kept right now.' });
    const settings = await this.settings.findOne({ userId }).lean();
    if (!settings?.consentAt) throw new ForbiddenException({ code: 'CONSENT_REQUIRED', message: 'Agree to progress photos being kept first.' });
    if (input.angle && !(await this.isPlus(userId, today))) throw new ForbiddenException({ code: 'PLUS_REQUIRED', message: 'Angles are part of Plus.' });
    if (!DAY.test(input.day) || input.day > today) throw new BadRequestException('A progress photo belongs to today or an earlier day.');
    const photo = decode(input.photo);
    if (!photo || photo.width < 64 || photo.height < 64 || photo.width > 4096 || photo.height > 4096) {
      throw new BadRequestException({ code: 'NOT_A_PHOTO', message: 'That is not a photo that can be kept.' });
    }
    const thumb = input.thumb ? decode(input.thumb) : null;
    const id = new Types.ObjectId();
    const files: { photo: PhotoFile; thumb?: PhotoFile } = { photo: { key: `progress/${userId}/${String(id)}.jpg`, width: photo.width, height: photo.height } };
    await this.storage.write(files.photo.key, 'image/jpeg', photo.bytes);
    if (thumb) {
      files.thumb = { key: `progress/${userId}/${String(id)}-t.jpg`, width: thumb.width, height: thumb.height };
      await this.storage.write(files.thumb.key, 'image/jpeg', thumb.bytes);
    }
    const slot = { userId, day: input.day, ...(input.angle ? { angle: input.angle } : { angle: { $exists: false } }) };
    const replaced = await this.photos.find(slot).lean<Row[]>();
    const row = await this.photos.create({
      _id: id,
      userId,
      day: input.day,
      ...(input.angle ? { angle: input.angle } : {}),
      ...(input.sessionId && isValidObjectId(input.sessionId) ? { sessionId: input.sessionId } : {}),
      ...files,
    });
    for (const old of replaced) await this.removeRow(old);
    return this.serialize(row.toObject() as Row, true);
  }

  /** Plus: gives a photo an angle (or, with `all`, every photo that has none). */
  async assign(userId: string, today: string, angle: ProgressAngle, id?: string): Promise<number> {
    if (!(await this.isPlus(userId, today))) throw new ForbiddenException({ code: 'PLUS_REQUIRED', message: 'Angles are part of Plus.' });
    if (!(PROGRESS_ANGLES as readonly string[]).includes(angle)) throw new BadRequestException('Not an angle.');
    if (id) {
      const row = await this.own(userId, id);
      // The slot it moves into keeps one photo: the moved one wins.
      const taken = await this.photos.find({ userId, day: row.day, angle, _id: { $ne: row._id } }).lean<Row[]>();
      for (const old of taken) await this.removeRow(old);
      await this.photos.updateOne({ _id: row._id, userId }, { $set: { angle } });
      return 1;
    }
    const result = await this.photos.updateMany({ userId, angle: { $exists: false } }, { $set: { angle } });
    return result.modifiedCount;
  }

  async remove(userId: string, id: string): Promise<void> {
    await this.removeRow(await this.own(userId, id));
  }

  private async removeRow(row: Row): Promise<void> {
    for (const file of [row.photo, row.thumb]) {
      if (!file) continue;
      const done = await this.storage.delete(file.key).catch(() => false);
      if (!done) this.logger.warn('A progress photo could not be deleted from storage.');
    }
    await this.photos.deleteOne({ _id: row._id, userId: row.userId });
  }

  private async own(userId: string, id: string): Promise<Row> {
    const row = isValidObjectId(id) ? await this.photos.findOne({ _id: id, userId }).lean<Row>() : null;
    if (!row) throw new NotFoundException('That photo is gone.');
    return row;
  }

  private async serialize(row: Row, full: boolean): Promise<ProgressPhoto> {
    const sign = (file?: PhotoFile) => (file && this.storage.configured ? this.storage.presignGet(file.key).catch(() => undefined) : Promise.resolve(undefined));
    const [thumbUrl, photoUrl] = await Promise.all([sign(row.thumb ?? row.photo), full ? sign(row.photo) : Promise.resolve(undefined)]);
    return {
      id: String(row._id),
      day: row.day,
      ...(row.angle ? { angle: row.angle } : {}),
      ...(row.sessionId ? { sessionId: row.sessionId } : {}),
      width: row.photo.width,
      height: row.photo.height,
      ...(thumbUrl ? { thumbUrl } : {}),
      ...(photoUrl ? { photoUrl } : {}),
      createdAt: new Date(row.createdAt).toISOString(),
    };
  }
}

function decode(data: string) {
  return cleanJpeg(new Uint8Array(Buffer.from(data.replace(/^data:image\/jpeg;base64,/, ''), 'base64')));
}

class ProgressQuery {
  @IsOptional() @IsString() angle?: string;
  @IsOptional() @IsString() before?: string;
  @IsOptional() @IsString() summary?: string;
  /** Read by `@Today()`. */
  @IsOptional() @IsString() today?: string;
}
class ProgressPutDto {
  @Matches(DAY) day!: string;
  @IsOptional() @IsIn(PROGRESS_ANGLES) angle?: ProgressAngle;
  @IsOptional() @IsMongoId() sessionId?: string;
  @IsString() @MaxLength(1_800_000) photo!: string;
  @IsOptional() @IsString() @MaxLength(200_000) thumb?: string;
}
class ProgressAnglesDto {
  @IsArray() @ArrayMaxSize(PROGRESS_ANGLES_MAX) @IsIn(PROGRESS_ANGLES, { each: true }) angles!: ProgressAngle[];
}
class ProgressAssignDto {
  @IsIn(PROGRESS_ANGLES) angle!: ProgressAngle;
}

/** Spec 055. Closed to pages (no `@ForPages`): a page has no body. */
@RequireModule('training')
@Controller('training/progress')
export class ProgressPhotosController {
  constructor(private readonly progress: ProgressPhotosService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  view(@CurrentUser('userId') userId: string, @Today() today: string, @Query() query: ProgressQuery) {
    return this.progress.view(userId, today, query);
  }

  @Get('photos/:id')
  @Header('Cache-Control', 'no-store')
  one(@CurrentUser('userId') userId: string, @Param('id') id: string) {
    return this.progress.one(userId, id);
  }

  @Post('consent')
  @HttpCode(204)
  async consent(@CurrentUser('userId') userId: string) {
    await this.progress.consent(userId);
  }

  @Put('angles')
  async angles(@CurrentUser('userId') userId: string, @Today() today: string, @Body() dto: ProgressAnglesDto) {
    return { angles: await this.progress.setAngles(userId, today, dto.angles) };
  }

  @Put('photos')
  @Header('Cache-Control', 'no-store')
  put(@CurrentUser('userId') userId: string, @Today() today: string, @Body() dto: ProgressPutDto) {
    return this.progress.put(userId, today, dto);
  }

  /** Gives every photo without an angle this angle (the question asked on moving to Plus). */
  @Post('assign')
  @HttpCode(200)
  async assignAll(@CurrentUser('userId') userId: string, @Today() today: string, @Body() dto: ProgressAssignDto) {
    return { assigned: await this.progress.assign(userId, today, dto.angle) };
  }

  @Patch('photos/:id')
  async assignOne(@CurrentUser('userId') userId: string, @Today() today: string, @Param('id') id: string, @Body() dto: ProgressAssignDto) {
    await this.progress.assign(userId, today, dto.angle, id);
    return this.progress.one(userId, id);
  }

  @Delete('photos/:id')
  @HttpCode(204)
  async remove(@CurrentUser('userId') userId: string, @Param('id') id: string) {
    await this.progress.remove(userId, id);
  }
}
