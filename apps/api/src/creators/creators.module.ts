import { BadRequestException, Body, ConflictException, Controller, Get, HttpCode, HttpException, Injectable, Module, NotFoundException, Param, Post, Put, ServiceUnavailableException, type OnModuleInit } from '@nestjs/common';
import { InjectModel, MongooseModule, Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Type } from 'class-transformer';
import { IsObject, IsOptional, IsString, Matches, MaxLength, MinLength, ValidateIf, ValidateNested } from 'class-validator';
import { isValidObjectId, type Model } from 'mongoose';
import {
  CREATOR_HANDLE_MAX,
  CREATOR_NAME_MAX,
  CREATOR_NOTE_MAX,
  CREATOR_CONTACT,
  CREATOR_REASON_MAX,
  CREATOR_SELF_LINK_MAX,
  CREATOR_SELF_LINK_PER_DAY,
  CREATOR_TRYBE_NAME_MAX,
  type CreatorApplicationInput,
  type CreatorHandles,
  type CreatorPerformance,
  type CreatorReview,
  type CreatorStatus,
  type CreatorLinkReason,
  type CreatorTrybeLinkState,
  type MyCreatorApplication,
  type TrybeCreatorList,
  type TrybeFigures,
} from '@life-portal/shared-types';
import { AccessService } from '../access/access.module';
import { AiCoreService } from '../ai/ai-core';
import { AiCoreModule } from '../ai/ai-core.module';
import { AsPerson } from '../auth/acting';
import { CurrentUser } from '../auth/current-user.decorator';
import { Today } from '../common/today';
import { NotificationsService } from '../notifications/notifications.service';
import { SocialModule, SocialService } from '../social/social.module';
import { BillingModule } from '../billing/billing';
import { TrybeService } from '../billing/trybe';
import { CreatorBonusesController, CreatorBonusesService, CreatorBonusRow, CreatorBonusSchema, CreatorSettingsRow, CreatorSettingsSchema } from './creator-bonuses';
import { TrybeBrandClient, trybeFailed, trybeRanges, type TrybeCodeCreator } from './trybe-brand';
import { autoMatch, matchReason, trybeCodeFromPaste, type LinkCandidate } from './creator-link-rules';
import { CreatorStatsController, CreatorStatsService, MyCreatorStatsController, MyCreatorVideosController } from './creator-stats';
import { CreatorBioService, MyCreatorBioController, PublicCreatorBioController } from './creator-bio';
import { UsageModule } from '../usage/usage.module';

/**
 * LP-279 (spec 063): the creator program (owner, 2026-12-08). A person applies on `/creators`
 * (one application per account); the developer approves, declines, or later revokes in
 * Menu → Creators. Approving turns on Plus from the `creator` source (`AiCoreService.setCreatorPlus`),
 * which the tier treats exactly like a paid Plus, with no end date unless one is chosen; revoking
 * removes it. Nothing a visitor or applicant does grants anything. The developer links an approved
 * creator to their Trybe creator to read their commission figures (`TrybeBrandClient`).
 *
 * The row is the person's: deleted and exported with the account (ACCOUNT_PLAN, owned). The grant
 * lives in `entitlements`, also deleted with the account.
 */
@Schema({ collection: 'creator_applications', timestamps: true, versionKey: false })
export class CreatorApplicationRow {
  @Prop({ required: true, unique: true }) userId!: string;
  @Prop({ required: true }) name!: string;
  @Prop({ type: Object, required: true }) handles!: CreatorHandles;
  /** Optional since LP-294: a creator not on Trybe yet applies without it. */
  @Prop() trybeName?: string;
  @Prop() note?: string;
  @Prop({ required: true, type: String, enum: ['pending', 'approved', 'declined', 'revoked'], index: true }) status!: CreatorStatus;
  @Prop({ required: true }) appliedAt!: Date;
  @Prop() decidedAt?: Date;
  /** The developer's account that made the last decision. */
  @Prop() decidedBy?: string;
  /** When it was approved: creator Plus began then. */
  @Prop() approvedAt?: Date;
  /** Why it was declined or revoked; shown to the person. */
  @Prop() reason?: string;
  /** The last day of creator Plus (YYYY-MM-DD), when the approval set one. */
  @Prop() plusUntil?: string;
  /** Trybe's `creator_<uuid>`: linked by the developer, automatically (LP-349) or by a pasted code (LP-344). */
  @Prop() trybeCreatorId?: string;
  /**
   * Set when the developer did not make the link: `auto` (LP-349, `reason` is what matched) or
   * `code` (LP-344, a pasted link code; `reason` when Trybe's name or a handle also matches).
   * Trybe's name for the creator and when. Cleared when the developer links or unlinks.
   */
  @Prop({ type: Object }) trybeSelfLink?: { kind: 'auto' | 'code'; creatorName: string; code?: string; reason?: CreatorLinkReason; at: Date };
  /** LP-349: Trybe creators the developer unlinked from this application: never matched automatically again. */
  @Prop({ type: [String], default: undefined }) trybeUnlinked?: string[];
  /** LP-355: the bio link's name (`/c/<name>`), their username by default (`CreatorBioService.nameOf`). */
  @Prop() bioName?: string;
  /** LP-355: when they changed it (once only). */
  @Prop() bioNameChangedAt?: Date;
  /** LP-355: the name they changed away from, still redirecting until `until` (90 days). */
  @Prop({ type: [{ name: String, until: Date, _id: false }], default: undefined }) bioOldNames?: { name: string; until: Date }[];
  /** LP-344: link attempts on one UTC day (YYYY-MM-DD), at most `CREATOR_SELF_LINK_PER_DAY`. */
  @Prop({ type: Object }) linkTries?: { day: string; count: number };
}
export const CreatorApplicationSchema = SchemaFactory.createForClass(CreatorApplicationRow);
CreatorApplicationSchema.index({ bioName: 1 }, { unique: true, sparse: true });
CreatorApplicationSchema.index({ 'bioOldNames.name': 1 });

class HandlesDto implements CreatorHandles {
  @IsOptional() @IsString() @MaxLength(CREATOR_HANDLE_MAX) instagram?: string;
  @IsOptional() @IsString() @MaxLength(CREATOR_HANDLE_MAX) tiktok?: string;
  @IsOptional() @IsString() @MaxLength(CREATOR_HANDLE_MAX) youtube?: string;
}
export class ApplyDto implements CreatorApplicationInput {
  @IsString() @MinLength(2) @MaxLength(CREATOR_NAME_MAX) name!: string;
  @IsObject() @ValidateNested() @Type(() => HandlesDto) handles!: HandlesDto;
  @IsOptional() @IsString() @MaxLength(CREATOR_TRYBE_NAME_MAX) trybeName?: string;
  @IsOptional() @IsString() @MaxLength(CREATOR_NOTE_MAX) note?: string;
}
/** LP-333: a creator link the signed-in person opened. Checked again by `cleanLaterClick()`. */
export class ClickDto {
  @IsString() @MaxLength(40) code!: string;
  @IsOptional() @IsString() @MaxLength(40) clickedAt?: string;
}
class ApproveDto {
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) plusUntil?: string;
}
class ReasonDto {
  @IsOptional() @IsString() @MaxLength(CREATOR_REASON_MAX) reason?: string;
}
/** LP-344: what the creator pasted; read by `trybeCodeFromPaste()`. */
export class SelfLinkDto {
  @IsString() @MaxLength(CREATOR_SELF_LINK_MAX) link!: string;
}
class LinkDto {
  @ValidateIf((dto: LinkDto) => dto.trybeCreatorId !== null)
  @Matches(/^creator_[0-9a-f-]{36}$/i, { message: 'Pick a creator from Trybe’s list.' })
  trybeCreatorId!: string | null;
}

/** A handle as typed, without spaces or a leading `@`. */
export function cleanHandle(value: string | undefined): string | undefined {
  const handle = value?.trim().replace(/^@+/, '').trim();
  return handle ? handle.slice(0, CREATOR_HANDLE_MAX) : undefined;
}

/** LP-344: where an application's own link to Trybe stands. */
function trybeLinkState(row: Pick<CreatorApplicationRow, 'trybeCreatorId'>): CreatorTrybeLinkState {
  return row.trybeCreatorId ? 'linked' : 'none';
}

const SELF_LINK_STATUSES: CreatorStatus[] = ['pending', 'approved'];

const STATUS_ORDER: Record<CreatorStatus, number> = { pending: 0, approved: 1, declined: 2, revoked: 3 };

@Injectable()
export class CreatorsService implements OnModuleInit {
  constructor(
    @InjectModel(CreatorApplicationRow.name) private readonly rows: Model<CreatorApplicationRow>,
    private readonly access: AccessService,
    private readonly ai: AiCoreService,
    private readonly social: SocialService,
    private readonly notifications: NotificationsService,
    private readonly trybe: TrybeBrandClient,
  ) {}

  onModuleInit() {
    this.notifications.register({
      type: 'creatorProgram',
      requires: [],
      windowMs: 0,
      personal: true,
      collapseKey: () => 'creatorProgram',
      // LP-344: approval opens `/creators` too, where the next steps (Trybe, the first video, the link) are.
      url: () => '/creators',
    });
  }

  /** `auto`: an unlinked pending or approved applicant opening their page is linked if they match (LP-349). */
  async mine(userId: string, options: { auto?: boolean } = {}): Promise<MyCreatorApplication> {
    let row = await this.rows.findOne({ userId }).lean();
    if (!row) return { status: 'none' };
    if (options.auto && (await this.autoLink(row))) row = (await this.rows.findOne({ userId }).lean()) ?? row;
    return {
      status: row.status,
      name: row.name,
      handles: row.handles,
      ...(row.trybeName ? { trybeName: row.trybeName } : {}),
      ...(row.note ? { note: row.note } : {}),
      ...((row.status === 'declined' || row.status === 'revoked') && row.reason ? { reason: row.reason } : {}),
      appliedAt: row.appliedAt.toISOString(),
      ...(row.decidedAt ? { decidedAt: row.decidedAt.toISOString() } : {}),
      ...(row.status === 'approved' && row.plusUntil ? { plusUntil: row.plusUntil } : {}),
      ...(SELF_LINK_STATUSES.includes(row.status) ? { trybeLink: trybeLinkState(row) } : {}),
    };
  }

  /**
   * LP-349: links an unlinked pending or approved application to the one Trybe creator of the
   * program whose name or Instagram/TikTok matches it exactly (`autoMatch`), unless that creator is
   * linked to another account or was unlinked from this one. Reads Trybe's creator list through the
   * client's cache, and only while unlinked, so opening a page costs a lookup at most. Only a
   * complete list counts (LP-351): a page that failed, or more than 500 creators, links nobody. Never throws:
   * a failure just leaves it unlinked. True when it linked.
   */
  async autoLink(row: CreatorApplicationRow, now = new Date()): Promise<boolean> {
    if (row.trybeCreatorId || !SELF_LINK_STATUSES.includes(row.status)) return false;
    try {
      // LP-351: only on the whole list, or a twin on a missing page would go unseen.
      const listed = await this.trybe.creators({ complete: true });
      if (trybeFailed(listed)) return false;
      const creators = (listed as { body: LinkCandidate[] }).body;
      const possible = creators.filter((creator) => matchReason(row, creator)).map((creator) => creator.id);
      if (!possible.length) return false;
      const taken = await this.rows.find({ userId: { $ne: row.userId }, trybeCreatorId: { $in: possible } }).select('trybeCreatorId').lean();
      const match = autoMatch(row, creators, { taken: new Set(taken.flatMap((item) => (item.trybeCreatorId ? [item.trybeCreatorId] : []))), skip: new Set(row.trybeUnlinked ?? []) });
      if (!match) return false;
      const done = await this.rows.updateOne(
        { userId: row.userId, status: { $in: SELF_LINK_STATUSES }, trybeCreatorId: { $exists: false }, trybeUnlinked: { $ne: match.creator.id } },
        { $set: { trybeCreatorId: match.creator.id, trybeSelfLink: { kind: 'auto', creatorName: match.creator.name.slice(0, 200), reason: match.reason, at: now } } },
      );
      return done.modifiedCount > 0;
    } catch {
      return false;
    }
  }

  /**
   * LP-344, the fallback behind "Did we send you a code?" since LP-349: the creator pastes a
   * `lifeportal.one/join?trybe=CODE` link or the code. The code names a Trybe creator through List
   * submissions (`codeCreators()`); a pasted address is never opened, and Trybe's
   * `jointrybe.com/s/…` page is refused (its id is not in the Brand API). It links right away
   * (owner, 2026-12-11): the money always goes to the real Trybe creator, so a wrong link shows
   * only counts and amounts, and the developer sees every link not their own, with whether the name
   * or a handle matched, and can unlink it. One Trybe creator is never linked to two applications.
   */
  async selfLink(userId: string, link: string, now = new Date()): Promise<MyCreatorApplication> {
    const row = await this.rows.findOne({ userId }).lean();
    if (!row || !SELF_LINK_STATUSES.includes(row.status)) throw new ConflictException({ code: 'WRONG_STATUS', message: 'Only a creator who has applied, or been approved, links to Trybe.' });
    if (row.trybeCreatorId) throw new ConflictException({ code: 'ALREADY_LINKED', message: 'Your account is already linked to Trybe.' });
    const pasted = trybeCodeFromPaste(link);
    if ('trybePage' in pasted) {
      throw new BadRequestException({ code: 'TRYBE_PAGE_LINK', message: `That’s Trybe’s page for your video; we can’t read it. We’ll link you automatically, or contact ${CREATOR_CONTACT}.` });
    }
    if ('unreadable' in pasted) {
      throw new BadRequestException({ code: 'UNREADABLE_LINK', message: 'We can’t read that. Paste a lifeportal.one link with “trybe=” in it, or the 8-character code after it.' });
    }
    await this.countTry(userId, now);
    const answer = await this.trybe.codeCreators();
    if (trybeFailed(answer)) throw new ServiceUnavailableException({ code: 'TRYBE_UNAVAILABLE', message: 'Couldn’t reach Trybe, try again later.' });
    const creator = (answer as { body: { codes: Record<string, TrybeCodeCreator> } }).body.codes[pasted.code];
    if (!creator) throw new NotFoundException({ code: 'UNKNOWN_CODE', message: 'Trybe hasn’t approved this video yet. Try again once it has.' });
    await this.refuseTaken(userId, creator.id);
    const listed = await this.trybe.creators();
    const profile = (!trybeFailed(listed) && (listed as { body: LinkCandidate[] }).body.find((item) => item.id === creator.id)) || { id: creator.id, name: creator.name };
    const reason = matchReason(row, { ...profile, name: creator.name });
    const done = await this.rows.updateOne(
      { userId, status: { $in: SELF_LINK_STATUSES }, trybeCreatorId: { $exists: false } },
      { $set: { trybeCreatorId: creator.id, trybeSelfLink: { kind: 'code', creatorName: creator.name.slice(0, 200), code: pasted.code, ...(reason ? { reason } : {}), at: now } } },
    );
    if (!done.matchedCount) throw new ConflictException({ code: 'ALREADY_LINKED', message: 'Your account is already linked to Trybe.' });
    return this.mine(userId);
  }

  /** At most `CREATOR_SELF_LINK_PER_DAY` link attempts per UTC day, so codes cannot be probed. */
  private async countTry(userId: string, now: Date): Promise<void> {
    const day = now.toISOString().slice(0, 10);
    const counted = await this.rows.updateOne({ userId, 'linkTries.day': day, 'linkTries.count': { $lt: CREATOR_SELF_LINK_PER_DAY } }, { $inc: { 'linkTries.count': 1 } });
    if (counted.matchedCount) return;
    const fresh = await this.rows.updateOne({ userId, 'linkTries.day': { $ne: day } }, { $set: { linkTries: { day, count: 1 } } });
    if (!fresh.matchedCount) throw new HttpException({ code: 'TOO_MANY_TRIES', message: 'That’s a lot of tries for one day. Try again tomorrow.' }, 429);
  }

  /** A Trybe creator already linked to another application is refused. */
  private async refuseTaken(userId: string, creatorId: string): Promise<void> {
    if (await this.rows.exists({ userId: { $ne: userId }, trybeCreatorId: creatorId })) {
      throw new ConflictException({ code: 'TRYBE_TAKEN', message: `This Trybe creator is already linked to another account; contact ${CREATOR_CONTACT}.` });
    }
  }

  /** One application per account. It only asks: nothing is granted until the developer approves. */
  async apply(userId: string, dto: CreatorApplicationInput): Promise<MyCreatorApplication> {
    const handles: CreatorHandles = Object.fromEntries(
      (['instagram', 'tiktok', 'youtube'] as const).flatMap((network) => {
        const handle = cleanHandle(dto.handles?.[network]);
        return handle ? [[network, handle]] : [];
      }),
    );
    if (!Object.keys(handles).length) throw new BadRequestException({ code: 'HANDLE_NEEDED', message: 'Give at least one of your Instagram, TikTok or YouTube handles.' });
    const name = dto.name.trim();
    const trybeName = dto.trybeName?.trim();
    if (name.length < 2) throw new BadRequestException('Give your name.');
    const note = dto.note?.trim();
    try {
      await this.rows.create({ userId, name, handles, ...(trybeName ? { trybeName } : {}), ...(note ? { note } : {}), status: 'pending', appliedAt: new Date() });
    } catch (error) {
      if ((error as { code?: number })?.code === 11000) throw new ConflictException({ code: 'ALREADY_APPLIED', message: 'You have already applied.' });
      throw error;
    }
    return this.mine(userId);
  }

  /** Menu → Creators: waiting first (oldest first), then approved, declined and revoked. */
  async list(developerId: string, today: string): Promise<CreatorReview[]> {
    this.access.requireDeveloper(developerId);
    const rows = await this.rows.find({}).limit(1000).lean();
    rows.sort((a, b) =>
      STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
      (a.status === 'pending' ? a.appliedAt.getTime() - b.appliedAt.getTime() : (b.decidedAt?.getTime() ?? 0) - (a.decidedAt?.getTime() ?? 0)),
    );
    const ids = rows.map((row) => row.userId);
    const [authors, grants] = await Promise.all([this.social.authors(ids), this.ai.creatorGrants(rows.filter((row) => row.status === 'approved').map((row) => row.userId))]);
    return rows.map((row) => {
      const grant = grants.get(row.userId);
      return {
        userId: row.userId,
        displayName: authors.get(row.userId)?.displayName ?? '',
        username: authors.get(row.userId)?.username ?? '',
        name: row.name,
        handles: row.handles,
        ...(row.trybeName ? { trybeName: row.trybeName } : {}),
        ...(row.note ? { note: row.note } : {}),
        status: row.status,
        appliedAt: row.appliedAt.toISOString(),
        ...(row.decidedAt ? { decidedAt: row.decidedAt.toISOString() } : {}),
        ...(row.reason ? { reason: row.reason } : {}),
        ...(row.status === 'approved'
          ? {
              plus: {
                active: !!grant?.active && (!grant.until || today <= grant.until),
                ...(row.approvedAt ? { since: row.approvedAt.toISOString().slice(0, 10) } : {}),
                ...(grant?.until ? { until: grant.until } : {}),
              },
            }
          : {}),
        ...(row.trybeCreatorId ? { trybeCreatorId: row.trybeCreatorId } : {}),
        ...(row.trybeCreatorId && row.trybeSelfLink
          ? {
              trybeSelfLink: {
                kind: row.trybeSelfLink.kind ?? 'code',
                creatorName: row.trybeSelfLink.creatorName,
                ...(row.trybeSelfLink.code ? { code: row.trybeSelfLink.code } : {}),
                ...(row.trybeSelfLink.reason ? { reason: row.trybeSelfLink.reason } : {}),
                at: new Date(row.trybeSelfLink.at).toISOString(),
              },
            }
          : {}),
      };
    });
  }

  private async decide(developerId: string, userId: string, from: CreatorStatus, set: Partial<CreatorApplicationRow>, unset: string[]): Promise<void> {
    this.access.requireDeveloper(developerId);
    const row = isValidObjectId(userId) ? await this.rows.findOne({ userId }).lean() : null;
    if (!row) throw new NotFoundException({ code: 'NO_APPLICATION', message: 'That account has not applied.' });
    const changed = await this.rows.updateOne(
      { userId, status: from },
      { $set: { ...set, decidedAt: new Date(), decidedBy: developerId }, ...(unset.length ? { $unset: Object.fromEntries(unset.map((field) => [field, ''])) } : {}) },
    );
    if (!changed.matchedCount) throw new ConflictException({ code: 'WRONG_STATUS', message: `This application is ${row.status}, not ${from}.` });
  }

  /** Pending → approved: creator Plus from today, until `plusUntil` or until revoked. */
  async approve(developerId: string, userId: string, input: { plusUntil?: string }, today: string): Promise<MyCreatorApplication> {
    this.access.requireDeveloper(developerId);
    if (input.plusUntil && input.plusUntil < today) throw new BadRequestException({ code: 'UNTIL_PAST', message: 'The end date must be today or later.' });
    await this.decide(developerId, userId, 'pending', { status: 'approved', approvedAt: new Date(), ...(input.plusUntil ? { plusUntil: input.plusUntil } : {}) }, ['reason', ...(input.plusUntil ? [] : ['plusUntil'])]);
    await this.ai.setCreatorPlus(userId, input.plusUntil ? { until: input.plusUntil } : {});
    void this.notifications.remind({ type: 'creatorProgram', recipientId: userId, targetId: 'approved' });
    // LP-349: once on approval, the automatic link.
    return this.mine(userId, { auto: true });
  }

  /** Pending → declined, with an optional short reason shown to the applicant. */
  async decline(developerId: string, userId: string, input: { reason?: string }): Promise<MyCreatorApplication> {
    const reason = input.reason?.trim();
    await this.decide(developerId, userId, 'pending', { status: 'declined', ...(reason ? { reason } : {}) }, reason ? [] : ['reason']);
    void this.notifications.remind({ type: 'creatorProgram', recipientId: userId, targetId: 'declined' });
    return this.mine(userId);
  }

  /** Approved → revoked: creator Plus ends now. A payment's Plus is untouched. */
  async revoke(developerId: string, userId: string, input: { reason?: string }): Promise<MyCreatorApplication> {
    const reason = input.reason?.trim();
    await this.decide(developerId, userId, 'approved', { status: 'revoked', ...(reason ? { reason } : {}) }, reason ? [] : ['reason']);
    await this.ai.setCreatorPlus(userId, null);
    void this.notifications.remind({ type: 'creatorProgram', recipientId: userId, targetId: 'revoked' });
    return this.mine(userId);
  }

  /** Link (or unlink) an approved or revoked creator to their Trybe creator. */
  async link(developerId: string, userId: string, trybeCreatorId: string | null): Promise<{ trybeCreatorId?: string }> {
    this.access.requireDeveloper(developerId);
    const row = isValidObjectId(userId) ? await this.rows.findOne({ userId }).lean() : null;
    if (!row) throw new NotFoundException({ code: 'NO_APPLICATION', message: 'That account has not applied.' });
    // LP-344: unlinking works at any status (a pending creator may have linked themselves); linking
    // is for an approved or revoked creator. Either way the developer's choice replaces a self-made link.
    if (trybeCreatorId && row.status !== 'approved' && row.status !== 'revoked') throw new ConflictException({ code: 'WRONG_STATUS', message: 'Only an approved creator is linked to Trybe.' });
    // LP-349: an unlinked creator is remembered, so the automatic match never links it again.
    await this.rows.updateOne(
      { userId },
      trybeCreatorId
        ? { $set: { trybeCreatorId }, $unset: { trybeSelfLink: '' } }
        : { $unset: { trybeCreatorId: '', trybeSelfLink: '' }, ...(row.trybeCreatorId ? { $addToSet: { trybeUnlinked: row.trybeCreatorId } } : {}) },
    );
    return trybeCreatorId ? { trybeCreatorId } : {};
  }

  /** Trybe's active creators, to link one. */
  async trybeCreators(developerId: string): Promise<TrybeCreatorList> {
    this.access.requireDeveloper(developerId);
    const answer = await this.trybe.creators();
    if (trybeFailed(answer)) return { creators: [], unavailable: answer.reason };
    return { creators: answer.body.map(({ id, name, avatarUrl }) => ({ id, name, ...(avatarUrl ? { avatarUrl } : {}) })) };
  }

  /** One linked creator's Trybe figures: the last 30 days, and since they joined (at most 365). */
  async performance(developerId: string, userId: string, today: string): Promise<CreatorPerformance> {
    this.access.requireDeveloper(developerId);
    const row = isValidObjectId(userId) ? await this.rows.findOne({ userId }).lean() : null;
    if (!row) throw new NotFoundException({ code: 'NO_APPLICATION', message: 'That account has not applied.' });
    if (!row.trybeCreatorId) return { unavailable: 'not_linked' };
    const ranges = trybeRanges(today);
    const last30 = await this.trybe.performance(row.trybeCreatorId, ranges.last30.start, ranges.last30.end);
    if (trybeFailed(last30)) return { unavailable: last30.reason };
    const creator = last30.body.creator;
    const since = trybeRanges(today, creator?.joinedAt).sinceJoined;
    const sinceJoined = since ? await this.trybe.performance(row.trybeCreatorId, since.start, since.end) : undefined;
    return {
      ...(creator ? { creator } : {}),
      last30: last30.body.figures,
      ...(!sinceJoined ? {} : trybeFailed(sinceJoined) ? { unavailable: sinceJoined.reason } : { sinceJoined: (sinceJoined as { body: { figures: TrybeFigures } }).body.figures }),
    };
  }
}

/** Closed to pages: a page is not a creator. */
@AsPerson()
@Controller('creators')
export class CreatorsController {
  constructor(
    private readonly creators: CreatorsService,
    private readonly trybeOrders: TrybeService,
  ) {}

  /**
   * LP-333: the browser reports a `?trybe=<code>` page opened signed in, with marketing consent.
   * Kept on the account (`select: false`), never answered back: always 204.
   */
  @Post('click') @HttpCode(204) async click(@CurrentUser('userId') userId: string, @Body() dto: ClickDto): Promise<void> {
    await this.trybeOrders.recordClick(userId, dto.code, dto.clickedAt);
  }
  @Get('me') mine(@CurrentUser('userId') userId: string) {
    return this.creators.mine(userId, { auto: true });
  }
  @Post('me') @HttpCode(200) apply(@CurrentUser('userId') userId: string, @Body() dto: ApplyDto) {
    return this.creators.apply(userId, dto);
  }
  @Post('me/trybe') @HttpCode(200) selfLink(@CurrentUser('userId') userId: string, @Body() dto: SelfLinkDto) {
    return this.creators.selfLink(userId, dto.link);
  }
  @Get('admin') list(@CurrentUser('userId') userId: string, @Today() today: string) {
    return this.creators.list(userId, today);
  }
  @Get('admin/trybe-creators') trybeCreators(@CurrentUser('userId') userId: string) {
    return this.creators.trybeCreators(userId);
  }
  @Post('admin/:userId/approve') @HttpCode(200) approve(@CurrentUser('userId') userId: string, @Param('userId') target: string, @Body() dto: ApproveDto, @Today() today: string) {
    return this.creators.approve(userId, target, dto, today);
  }
  @Post('admin/:userId/decline') @HttpCode(200) decline(@CurrentUser('userId') userId: string, @Param('userId') target: string, @Body() dto: ReasonDto) {
    return this.creators.decline(userId, target, dto);
  }
  @Post('admin/:userId/revoke') @HttpCode(200) revoke(@CurrentUser('userId') userId: string, @Param('userId') target: string, @Body() dto: ReasonDto) {
    return this.creators.revoke(userId, target, dto);
  }
  @Put('admin/:userId/trybe') link(@CurrentUser('userId') userId: string, @Param('userId') target: string, @Body() dto: LinkDto) {
    return this.creators.link(userId, target, dto.trybeCreatorId);
  }
  @Get('admin/:userId/trybe') performance(@CurrentUser('userId') userId: string, @Param('userId') target: string, @Today() today: string) {
    return this.creators.performance(userId, target, today);
  }
}

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: CreatorApplicationRow.name, schema: CreatorApplicationSchema },
      { name: CreatorBonusRow.name, schema: CreatorBonusSchema },
      { name: CreatorSettingsRow.name, schema: CreatorSettingsSchema },
    ]),
    SocialModule,
    AiCoreModule,
    BillingModule,
    UsageModule,
  ],
  // LP-331: the bonus routes come first, so `admin/bonuses` is never read as `admin/:userId`.
  controllers: [CreatorBonusesController, CreatorStatsController, MyCreatorStatsController, MyCreatorVideosController, MyCreatorBioController, PublicCreatorBioController, CreatorsController],
  providers: [CreatorsService, CreatorBonusesService, CreatorStatsService, CreatorBioService, TrybeBrandClient],
})
export class CreatorsModule {}
