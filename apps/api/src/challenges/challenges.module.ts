import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Injectable, Module, NotFoundException, OnModuleInit, Param, Post, Query, UseInterceptors } from '@nestjs/common';
import { InjectModel, MongooseModule, Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { IsIn, IsInt, IsOptional, IsString, Matches, MaxLength, IsMongoId, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { isValidObjectId, type Model } from 'mongoose';
import {
  CHALLENGE_LENGTHS,
  CHALLENGE_METRICS,
  CHALLENGE_METRIC_TEXT,
  type ChallengeMetric,
  type ChallengeRules,
  type ChallengeView,
  type ChatMessage,
  type ChatPerson,
} from '@life-portal/shared-types';
import { addDays, challengeDayNumber, challengeDays, challengeRules, challengeStandings, challengeStatus, type ChallengeDayFacts } from '@life-portal/shared-domain';
import { RequireModule } from '../access/access.module';
import { CurrentUser } from '../auth/current-user.decorator';
import { Today } from '../common/today';
import { MessagesModule } from '../messages/messages.module';
import { MessagesService } from '../messages/messages.service';
import { NutritionModule } from '../nutrition/nutrition.module';
import { NutritionService } from '../nutrition/nutrition.service';
import { SocialGraphModule, SocialGraphService } from '../social-graph/social-graph.module';
import { SocialModule, SocialNoStore, SocialService } from '../social/social.module';
import { TrainingModule } from '../training/training.module';
import { TrainingPortalService } from '../training/portal.service';

/**
 * Spec 057, slice 2: challenges in a group chat (race format). A challenge stores what it
 * measures, when, and who joined; every score is worked out on read from each person's own data
 * through Nutrition's and Training's reads, and others only ever see a tick per day and a total.
 * See specs/057-groups-challenges/spec.md and docs/modules/challenges.md.
 */
@Schema({ collection: 'challenges', timestamps: true, versionKey: false })
export class ChallengeRecord {
  /** The conversation it belongs to: a group, or a direct chat (a duel). */
  @Prop({ required: true, index: true }) groupId!: string;
  @Prop() duel?: boolean;
  @Prop() createdBy?: string;
  @Prop({ required: true, maxlength: 60 }) title!: string;
  @Prop({ type: String, enum: CHALLENGE_METRICS, required: true }) metric!: ChallengeMetric;
  /** What a correct day is, as the creator set it (defaults filled in at creation). */
  @Prop({ type: { _id: false, proteinG: Number, deficitKcal: Number, floorKcal: Number, surplusMinKcal: Number, surplusMaxKcal: Number } })
  rules?: ChallengeRules;
  @Prop({ required: true }) startDay!: string;
  @Prop({ required: true }) endDay!: string;
  @Prop({ required: true }) days!: number;
  @Prop({ type: [{ _id: false, userId: { type: String, required: true }, joinedAt: { type: Date, required: true } }], default: [] })
  participants!: { userId: string; joinedAt: Date }[];
  createdAt!: Date;
}
export const ChallengeSchema = SchemaFactory.createForClass(ChallengeRecord);
ChallengeSchema.index({ 'participants.userId': 1 });
type ChallengeRow = ChallengeRecord & { _id: unknown };

/** How far ahead a challenge may start. */
const START_WITHIN_DAYS = 14;
/** A card's standings are worked out at most this often per reader. */
const CARD_CACHE_MS = 15_000;

/** Checked in full by `challengeRules()`; here only their shape. */
class ChallengeRulesDto implements ChallengeRules {
  @IsOptional() @IsInt() proteinG?: number;
  @IsOptional() @IsInt() deficitKcal?: number;
  @IsOptional() @IsInt() floorKcal?: number;
  @IsOptional() @IsInt() surplusMinKcal?: number;
  @IsOptional() @IsInt() surplusMaxKcal?: number;
}

class CreateChallengeDto {
  @IsMongoId() groupId!: string;
  @IsIn(CHALLENGE_METRICS) metric!: ChallengeMetric;
  @Type(() => Number) @IsIn(CHALLENGE_LENGTHS) days!: (typeof CHALLENGE_LENGTHS)[number];
  @Matches(/^\d{4}-\d{2}-\d{2}$/) startDay!: string;
  @IsOptional() @IsString() @MaxLength(60) title?: string;
  @IsOptional() @ValidateNested() @Type(() => ChallengeRulesDto) rules?: ChallengeRulesDto;
}
class ListQuery {
  @IsMongoId() groupId!: string;
  @IsOptional() @IsString() today?: string;
}

@Injectable()
export class ChallengesService implements OnModuleInit {
  private readonly cards = new Map<string, { at: number; view: ChallengeView }>();

  constructor(
    @InjectModel(ChallengeRecord.name) private readonly challenges: Model<ChallengeRecord>,
    private readonly messages: MessagesService,
    private readonly nutrition: NutritionService,
    private readonly training: TrainingPortalService,
    private readonly social: SocialService,
    private readonly graph: SocialGraphService,
  ) {}

  onModuleInit() {
    this.messages.registerChallenges({
      // A card in the chat: as it stands now, for that reader (cached a few seconds).
      card: async (viewerId, challengeId) => {
        const key = `${viewerId}:${challengeId}`;
        const hit = this.cards.get(key);
        if (hit && Date.now() - hit.at < CARD_CACHE_MS) return hit.view;
        const row = isValidObjectId(challengeId) ? await this.challenges.findById(challengeId).lean<ChallengeRow>() : null;
        if (!row) return undefined;
        const view = await this.view(viewerId, row, new Date().toISOString().slice(0, 10));
        if (this.cards.size > 2000) this.cards.clear();
        this.cards.set(key, { at: Date.now(), view });
        return view;
      },
      groupGone: async (groupId) => {
        await this.challenges.deleteMany({ groupId });
      },
    });
  }

  private async row(userId: string, id: string): Promise<ChallengeRow> {
    const row = isValidObjectId(id) ? await this.challenges.findById(id).lean<ChallengeRow>() : null;
    if (!row) throw new NotFoundException('Challenge not found.');
    // Only the group's members: anyone else gets what a missing one gets.
    await this.messages.groupMembers(userId, row.groupId).catch(() => {
      throw new NotFoundException('Challenge not found.');
    });
    return row;
  }

  /** A member starts one; they are in it, and its card goes into the chat. */
  async create(userId: string, today: string, input: CreateChallengeDto): Promise<{ challenge: ChallengeView; message: ChatMessage }> {
    await this.messages.groupMembers(userId, input.groupId);
    const duel = await this.messages.isDirect(input.groupId);
    if (input.startDay < today || input.startDay > addDays(today, START_WITHIN_DAYS)) throw new BadRequestException(`Start today or within ${START_WITHIN_DAYS} days.`);
    const rules = challengeRules(input.metric, { ...input.rules });
    if (typeof rules === 'string') throw new BadRequestException(rules);
    const days = challengeDays(input.startDay, input.days);
    const created = await this.challenges.create({
      groupId: input.groupId,
      ...(duel ? { duel: true } : {}),
      createdBy: userId,
      title: input.title?.replace(/\s+/g, ' ').trim().slice(0, 60) || `${CHALLENGE_METRIC_TEXT[input.metric].name}, ${input.days} days`,
      metric: input.metric,
      ...(Object.keys(rules).length ? { rules } : {}),
      startDay: input.startDay,
      endDay: days[days.length - 1],
      days: input.days,
      participants: [{ userId, joinedAt: new Date() }],
    });
    const message = await this.messages.postChallengeCard(userId, input.groupId, String(created._id), 'invite');
    return { challenge: await this.view(userId, created.toObject() as ChallengeRow, today), message };
  }

  /** Joining is open until the end of the first day. */
  async join(userId: string, id: string, today: string): Promise<ChallengeView> {
    const row = await this.row(userId, id);
    if (today > row.startDay) throw new ForbiddenException('This challenge has already started.');
    await this.challenges.updateOne({ _id: id, 'participants.userId': { $ne: userId } }, { $push: { participants: { userId, joinedAt: new Date() } } });
    this.forget(id);
    return this.view(userId, (await this.challenges.findById(id).lean<ChallengeRow>())!, today);
  }

  /** Leaving takes your scores out of the standings. */
  async leave(userId: string, id: string, today: string): Promise<ChallengeView> {
    await this.row(userId, id);
    await this.challenges.updateOne({ _id: id }, { $pull: { participants: { userId } } });
    this.forget(id);
    return this.view(userId, (await this.challenges.findById(id).lean<ChallengeRow>())!, today);
  }

  async one(userId: string, id: string, today: string): Promise<ChallengeView> {
    return this.view(userId, await this.row(userId, id), today);
  }

  async list(userId: string, groupId: string, today: string): Promise<ChallengeView[]> {
    await this.messages.groupMembers(userId, groupId);
    const rows = await this.challenges.find({ groupId }).sort({ startDay: -1 }).limit(20).lean<ChallengeRow[]>();
    return Promise.all(rows.map((row) => this.view(userId, row, today)));
  }

  /** "Share standings": a card with the standings as they are whenever it is read. */
  async share(userId: string, id: string): Promise<ChatMessage> {
    const row = await this.row(userId, id);
    return this.messages.postChallengeCard(userId, row.groupId, id, 'standings');
  }

  private forget(id: string) {
    for (const key of this.cards.keys()) if (key.endsWith(`:${id}`)) this.cards.delete(key);
  }

  /** What one participant's days were, as far as this challenge's metric needs. */
  private async facts(userId: string, row: ChallengeRow, to: string): Promise<Map<string, ChallengeDayFacts>> {
    const out = new Map<string, ChallengeDayFacts>();
    if (to < row.startDay) return out;
    const blank = (): ChallengeDayFacts => ({ entries: 0, eatenKcal: 0, proteinG: 0, workouts: 0 });
    if (row.metric === 'workouts') {
      for (const [day, count] of await this.training.workoutsPerDay(userId, row.startDay, to)) out.set(day, { ...blank(), workouts: count });
      return out;
    }
    for (const day of await this.nutrition.challengeDays(userId, row.startDay, to)) out.set(day.day, { ...blank(), ...day });
    return out;
  }

  private async view(viewerId: string, row: ChallengeRow, today: string): Promise<ChallengeView> {
    const id = String(row._id);
    const blocked = new Set(await this.graph.blockedUserIds(viewerId));
    const shown = row.participants.map((participant) => participant.userId).filter((userId) => !blocked.has(userId));
    const people = await this.social.authors(shown);
    const person = (userId: string): ChatPerson => people.get(userId) ?? { userId, displayName: 'Former member', username: '' };
    const last = today > row.endDay ? row.endDay : today;
    const members = await Promise.all(shown.map(async (userId) => ({ userId, facts: await this.facts(userId, row, last) })));
    const status = challengeStatus(row.startDay, row.endDay, today);
    return {
      id,
      groupId: row.groupId,
      duel: row.duel === true,
      title: row.title,
      metric: row.metric,
      rules: row.rules ?? {},
      format: 'race',
      startDay: row.startDay,
      endDay: row.endDay,
      days: row.days,
      dayNumber: challengeDayNumber(row.startDay, row.endDay, today),
      status,
      ...(row.createdBy ? { createdBy: row.createdBy } : {}),
      joined: row.participants.some((participant) => participant.userId === viewerId),
      canJoin: today <= row.startDay,
      participants: shown.map(person),
      standings: challengeStandings(row.metric, challengeDays(row.startDay, row.days), last, members, row.rules ?? {}).map(({ userId, ...rest }) => ({ person: person(userId), ...rest })),
    };
  }
}

/** Behind the `groups` switch, like group chats. A page never takes part (closed to pages). */
@RequireModule('groups')
@UseInterceptors(SocialNoStore)
@Controller('challenges')
export class ChallengesController {
  constructor(private readonly challenges: ChallengesService) {}

  @Post() create(@CurrentUser('userId') userId: string, @Today() today: string, @Body() dto: CreateChallengeDto) {
    return this.challenges.create(userId, today, dto);
  }
  @Get() list(@CurrentUser('userId') userId: string, @Today() today: string, @Query() query: ListQuery) {
    return this.challenges.list(userId, query.groupId, today);
  }
  @Get(':id') one(@CurrentUser('userId') userId: string, @Today() today: string, @Param('id') id: string) {
    return this.challenges.one(userId, id, today);
  }
  @Post(':id/join') join(@CurrentUser('userId') userId: string, @Today() today: string, @Param('id') id: string) {
    return this.challenges.join(userId, id, today);
  }
  @Delete(':id/join') leave(@CurrentUser('userId') userId: string, @Today() today: string, @Param('id') id: string) {
    return this.challenges.leave(userId, id, today);
  }
  @Post(':id/share') share(@CurrentUser('userId') userId: string, @Param('id') id: string) {
    return this.challenges.share(userId, id);
  }
}

@Module({
  imports: [MongooseModule.forFeature([{ name: ChallengeRecord.name, schema: ChallengeSchema }]), MessagesModule, NutritionModule, TrainingModule, SocialModule, SocialGraphModule],
  controllers: [ChallengesController],
  providers: [ChallengesService],
})
export class ChallengesModule {}
