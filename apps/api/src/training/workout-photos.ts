import { BadRequestException, Body, Controller, Delete, Header, HttpCode, Injectable, Logger, NotFoundException, Param, Put, ServiceUnavailableException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { isValidObjectId, type Model } from 'mongoose';
import type { WorkoutPhoto } from '@life-portal/shared-types';
import { cleanJpeg } from '@life-portal/shared-domain';
import { RequireModule } from '../access/access.module';
import { CurrentUser } from '../auth/current-user.decorator';
import { StorageService } from '../storage/storage.module';
import { WorkoutSession } from './training.schemas';

type PhotoFile = { key: string; width: number; height: number };
type Row = { _id: unknown; photo?: PhotoFile; thumb?: PhotoFile };

/**
 * LP-116: a photo of a workout, to remember it by. Re-drawn on the phone (that strips GPS), sent
 * once, checked to be a real JPEG with its metadata stripped (`cleanJpeg`), and kept in the
 * person's private storage at `training/<user>/<session>-<n>.jpg` (and `-t` for the small copy).
 * Read only through signed links made per read. A person's own, never shared by itself: a post
 * of the workout carries its own copy of a photo, through the post media path.
 */
@Injectable()
export class WorkoutPhotosService {
  private readonly logger = new Logger(WorkoutPhotosService.name);

  constructor(
    @InjectModel(WorkoutSession.name) private readonly sessions: Model<WorkoutSession>,
    private readonly storage: StorageService,
  ) {}

  /** Puts (or replaces) a workout's photo. */
  async put(userId: string, sessionId: string, photoData: string, thumbData?: string): Promise<WorkoutPhoto> {
    if (!this.storage.configured) throw new ServiceUnavailableException({ code: 'NO_STORAGE', message: 'Photos cannot be kept right now.' });
    const row = await this.own(userId, sessionId);
    const photo = decode(photoData);
    if (!photo || photo.width < 64 || photo.height < 64 || photo.width > 4096 || photo.height > 4096) {
      throw new BadRequestException({ code: 'NOT_A_PHOTO', message: 'That is not a photo that can be kept.' });
    }
    const thumb = thumbData ? decode(thumbData) : null;
    // A new name each time, so a replaced photo is never served from a cached link.
    const stamp = Date.now().toString(36);
    const files: { photo: PhotoFile; thumb?: PhotoFile } = { photo: { key: `training/${userId}/${sessionId}-${stamp}.jpg`, width: photo.width, height: photo.height } };
    await this.storage.write(files.photo.key, 'image/jpeg', photo.bytes);
    if (thumb) {
      files.thumb = { key: `training/${userId}/${sessionId}-${stamp}-t.jpg`, width: thumb.width, height: thumb.height };
      await this.storage.write(files.thumb.key, 'image/jpeg', thumb.bytes);
    }
    await this.sessions.updateOne({ _id: sessionId, userId }, files.thumb ? { $set: files } : { $set: files, $unset: { thumb: '' } });
    await this.deleteFiles(row);
    return (await this.signed({ _id: sessionId, ...files }, true))!;
  }

  async remove(userId: string, sessionId: string): Promise<void> {
    const row = await this.own(userId, sessionId);
    await this.sessions.updateOne({ _id: sessionId, userId }, { $unset: { photo: '', thumb: '' } });
    await this.deleteFiles(row);
  }

  /** The photo's signed links for a list (`full` false: the small copy only) or a detail. */
  async signed(row: Row, full: boolean): Promise<WorkoutPhoto | undefined> {
    const shown = row.thumb ?? row.photo;
    if (!shown || !this.storage.configured) return undefined;
    const sign = (file?: PhotoFile) => (file ? this.storage.presignGet(file.key).catch(() => undefined) : Promise.resolve(undefined));
    const [thumbUrl, photoUrl] = await Promise.all([sign(shown), full ? sign(row.photo) : Promise.resolve(undefined)]);
    const size = row.photo ?? shown;
    return { ...(thumbUrl ? { thumbUrl } : {}), ...(photoUrl ? { photoUrl } : {}), width: size.width, height: size.height };
  }

  /** The files of a workout being deleted (`SessionsService.remove`). Never throws. */
  async deleteFiles(row: Row): Promise<void> {
    for (const file of [row.photo, row.thumb]) {
      if (!file) continue;
      const done = await this.storage.delete(file.key).catch(() => false);
      if (!done) this.logger.warn('A workout photo could not be deleted from storage.');
    }
  }

  private async own(userId: string, sessionId: string): Promise<Row> {
    const row = isValidObjectId(sessionId) ? await this.sessions.findOne({ _id: sessionId, userId }).select('photo thumb').lean<Row>() : null;
    if (!row) throw new NotFoundException('That workout is gone.');
    return row;
  }
}

function decode(data: string) {
  const base64 = data.replace(/^data:image\/jpeg;base64,/, '');
  return cleanJpeg(new Uint8Array(Buffer.from(base64, 'base64')));
}

class WorkoutPhotoDto {
  /** A JPEG re-drawn on the phone (1600 px, no location), base64. */
  @IsString() @MaxLength(1_800_000) photo!: string;
  /** A 400 px copy for lists. */
  @IsOptional() @IsString() @MaxLength(200_000) thumb?: string;
}

/** Closed to pages (no `@ForPages`): a page has no workouts. */
@RequireModule('training')
@Controller('training/sessions')
export class WorkoutPhotosController {
  constructor(private readonly photos: WorkoutPhotosService) {}

  @Put(':id/photo')
  @Header('Cache-Control', 'no-store')
  put(@CurrentUser('userId') userId: string, @Param('id') id: string, @Body() dto: WorkoutPhotoDto) {
    return this.photos.put(userId, id, dto.photo, dto.thumb);
  }

  @Delete(':id/photo')
  @HttpCode(204)
  async remove(@CurrentUser('userId') userId: string, @Param('id') id: string) {
    await this.photos.remove(userId, id);
  }
}
