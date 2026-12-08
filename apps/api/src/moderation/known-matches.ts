import { Global, Inject, Injectable, Logger, Module, NotFoundException, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectModel, MongooseModule, Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Model, isValidObjectId } from 'mongoose';
import type { KnownImageMatchView } from '@life-portal/shared-types';
import type { KnownImageMatch } from '@life-portal/shared-domain';
import { AuthService } from '../auth/auth.service';
import { knownImageMatchEmail } from '../auth/emails';
import { CONFIG, type AppConfig } from '../config/configuration';
import { MAILER, type Mailer } from '../mail/mailer';

/** What a suspension needs; `AuthService` provides it, found at run time to keep the modules apart. */
interface Suspender {
  suspend(userId: string, reason: string): Promise<unknown>;
}

/** The reason a suspended person is told (docs/runbooks/csam-reporting.md): never what was found. */
export const MATCH_SUSPENSION_REASON = 'A serious breach of the community rules.';

/**
 * LP-262: a photo that matched known child sexual abuse material (Microsoft PhotoDNA). The
 * evidence record for the report: where, whose, Microsoft's details and the files' storage keys
 * (which never leave the API). Owned by the account; a suspended account cannot sign in or delete,
 * so it is kept as long as the account is (docs/runbooks/csam-reporting.md: 90 days or longer if
 * an authority asks).
 */
@Schema({ collection: 'known_image_matches', timestamps: true })
export class KnownImageMatchRecord {
  @Prop({ required: true, index: true }) userId!: string;
  @Prop({ required: true, enum: ['post', 'profilePhoto', 'wallpaper', 'message'] }) where!: 'post' | 'profilePhoto' | 'wallpaper' | 'message';
  @Prop() postId?: string;
  /** LP-268: the chat a refused message was sent in. */
  @Prop() conversationId?: string;
  /**
   * The matched files, for the report's upload. Never returned. `{key}` so account deletion finds
   * and removes them (`FILE_COLLECTIONS`, `storageKeysIn`).
   */
  @Prop({ type: [{ _id: false, key: String }], default: undefined }) files?: { key: string }[];
  @Prop({
    type: [{ _id: false, source: String, violations: [String], matchId: String, distance: Number, trackingId: String }],
    required: true,
  })
  matches!: Omit<KnownImageMatch, 'index'>[];
  @Prop({ required: true }) foundAt!: Date;
  /** When the reviewer marked it reported; the references stay in their private note. */
  @Prop() reportedAt?: Date;
}
export const KnownImageMatchSchema = SchemaFactory.createForClass(KnownImageMatchRecord);
KnownImageMatchSchema.index({ reportedAt: 1, foundAt: -1 });

export interface PersonLookup {
  displayName: string;
  username?: string;
}

@Injectable()
export class KnownMatchesService {
  private readonly log = new Logger('KnownMatches');

  constructor(
    @InjectModel(KnownImageMatchRecord.name) private readonly records: Model<KnownImageMatchRecord>,
    @Inject(CONFIG) private readonly config: AppConfig,
    private readonly moduleRef: ModuleRef,
    @Optional() @Inject(MAILER) private readonly mailer: Mailer | null = null,
  ) {}

  /**
   * A match was found: kept as evidence, the account suspended at once (everything it posted is
   * hidden from everyone), and the reviewer told without naming anyone. Never throws: the caller
   * has already hidden what matched.
   */
  async found(input: { userId: string; where: 'post' | 'profilePhoto' | 'wallpaper' | 'message'; postId?: string; conversationId?: string; keys?: string[]; matches: KnownImageMatch[]; developerEmail: () => Promise<string | undefined> }): Promise<string | undefined> {
    let recordId: string | undefined;
    try {
      const created = await this.records.create({
        userId: input.userId,
        where: input.where,
        ...(input.postId ? { postId: input.postId } : {}),
        ...(input.conversationId ? { conversationId: input.conversationId } : {}),
        ...(input.keys?.length ? { files: input.keys.map((key) => ({ key })) } : {}),
        matches: input.matches.map(({ index: _index, ...rest }) => rest),
        foundAt: new Date(),
      });
      recordId = String(created._id);
    } catch (error) {
      this.log.error(`Could not record a known-image match: ${(error as Error).name}`);
    }
    try {
      const auth = await this.suspender();
      if (auth && input.userId !== this.config.developerUserId) await auth.suspend(input.userId, MATCH_SUSPENSION_REASON);
    } catch (error) {
      this.log.error(`Could not suspend after a known-image match: ${(error as Error).name}`);
    }
    if (this.mailer && this.config.webBaseUrl) {
      const link = `${this.config.webBaseUrl}/settings/reports`;
      void input
        .developerEmail()
        .then((to) => (to ? this.mailer?.send(knownImageMatchEmail(to, link)) : undefined))
        .catch((error: unknown) => this.log.warn(`Could not send the match notice: ${(error as Error).name}`));
    }
    return recordId;
  }

  /** Matches not yet marked reported, newest first, for the review queue. */
  async open(lookup: (userId: string) => Promise<PersonLookup | null>, suspended: (ids: string[]) => Promise<Set<string>>): Promise<KnownImageMatchView[]> {
    const rows = await this.records.find({ reportedAt: { $exists: false } }).sort({ foundAt: -1 }).limit(100).lean();
    const away = await suspended([...new Set(rows.map((row) => row.userId))]);
    const views: KnownImageMatchView[] = [];
    for (const row of rows) {
      const person = await lookup(row.userId);
      views.push({
        id: String((row as { _id: unknown })._id),
        where: row.where,
        ...(row.postId ? { postId: row.postId } : {}),
        ...(row.conversationId ? { conversationId: row.conversationId } : {}),
        account: { id: row.userId, displayName: person?.displayName ?? 'Former member', ...(person?.username ? { username: person.username } : {}), suspended: away.has(row.userId) },
        foundAt: row.foundAt.toISOString(),
        matches: row.matches.map((match) => ({ source: match.source, violations: match.violations ?? [], ...(match.matchId ? { matchId: match.matchId } : {}), ...(typeof match.distance === 'number' ? { distance: match.distance } : {}), ...(match.trackingId ? { trackingId: match.trackingId } : {}) })),
      });
    }
    return views;
  }

  /** The reviewer reported it (runbook step 4); it leaves the queue. The record stays. */
  async markReported(id: string): Promise<{ success: true }> {
    if (!isValidObjectId(id)) throw new NotFoundException('Match not found.');
    const result = await this.records.updateOne({ _id: id, reportedAt: { $exists: false } }, { $set: { reportedAt: new Date() } });
    if (!result.matchedCount && !(await this.records.exists({ _id: id }))) throw new NotFoundException('Match not found.');
    return { success: true };
  }

  /** Found at run time rather than injected, so moderation does not import the auth module. */
  private async suspender(): Promise<Suspender | null> {
    try {
      return this.moduleRef.get(AuthService, { strict: false }) as Suspender;
    } catch {
      return null;
    }
  }
}

@Global()
@Module({
  imports: [MongooseModule.forFeature([{ name: KnownImageMatchRecord.name, schema: KnownImageMatchSchema }])],
  providers: [KnownMatchesService],
  exports: [KnownMatchesService],
})
export class KnownMatchesModule {}
