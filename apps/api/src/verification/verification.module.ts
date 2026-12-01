import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Injectable, Module, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { InjectModel, MongooseModule, Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsOptional, IsString, IsUrl, MaxLength, MinLength } from 'class-validator';
import { isValidObjectId, type Model } from 'mongoose';
import {
  VERIFICATION_LINKS_MAX,
  VERIFICATION_NAME_MAX,
  VERIFICATION_NOTE_MAX,
  VERIFICATION_REASON_MAX,
  type MyVerification,
  type VerificationRequestInput,
  type VerificationReview,
} from '@life-portal/shared-types';
import { AccessService } from '../access/access.module';
import { AiCoreService } from '../ai/ai-core';
import { AiCoreModule } from '../ai/ai-core.module';
import { AsPerson } from '../auth/acting';
import { CurrentUser } from '../auth/current-user.decorator';
import { Today } from '../common/today';
import { SocialModule, SocialService } from '../social/social.module';

/**
 * LP-90: the verified mark for a person (owner, 2026-12-01). A person on Plus asks with the name
 * they are known by and one to three links that show the account is theirs; the owner approves
 * or declines by hand in Menu → People. No identity document is taken or stored.
 *
 * One row per person: their latest request and what was decided. The approval itself lives on
 * the social profile (`verified`), where naming someone already reads; whether the mark shows is
 * decided on read, because it also needs Plus today (`SocialService`). A page has no request:
 * pages keep the owner's "official" mark.
 */
@Schema({ collection: 'verification_requests', timestamps: true, versionKey: false })
export class VerificationRow {
  @Prop({ required: true, unique: true }) userId!: string;
  @Prop({ required: true }) name!: string;
  @Prop({ type: [String], default: [] }) links!: string[];
  @Prop() note?: string;
  @Prop({ required: true, type: String, enum: ['pending', 'approved', 'declined'], index: true }) status!: 'pending' | 'approved' | 'declined';
  /** Why it was declined; shown to the person. */
  @Prop() reason?: string;
  @Prop({ required: true }) requestedAt!: Date;
  @Prop() decidedAt?: Date;
}
export const VerificationSchema = SchemaFactory.createForClass(VerificationRow);

class RequestDto implements VerificationRequestInput {
  @IsString() @MinLength(2) @MaxLength(VERIFICATION_NAME_MAX) name!: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(VERIFICATION_LINKS_MAX)
  @IsUrl({ protocols: ['https'], require_protocol: true }, { each: true, message: 'Each link must be a full https address.' })
  @MaxLength(300, { each: true })
  links!: string[];
  @IsOptional() @IsString() @MaxLength(VERIFICATION_NOTE_MAX) note?: string;
}

class DecideDto {
  @IsBoolean() approve!: boolean;
  @IsOptional() @IsString() @MaxLength(VERIFICATION_REASON_MAX) reason?: string;
}

@Injectable()
export class VerificationService {
  constructor(
    @InjectModel(VerificationRow.name) private readonly rows: Model<VerificationRow>,
    private readonly social: SocialService,
    private readonly ai: AiCoreService,
    private readonly access: AccessService,
  ) {}

  async mine(userId: string, today: string): Promise<MyVerification> {
    const [row, facts, tier] = await Promise.all([this.rows.findOne({ userId }).lean(), this.social.verificationFacts([userId]), this.ai.tierOf(userId, today)]);
    const plus = tier === 'plus';
    if (!row) return { status: 'none', plus };
    // Approved, but the profile no longer carries it: the display name was changed since.
    const status = row.status === 'approved' && !facts.get(userId)?.verified ? ('lapsed' as const) : row.status;
    return {
      status,
      plus,
      name: row.name,
      links: row.links,
      ...(row.note ? { note: row.note } : {}),
      ...(row.status === 'declined' && row.reason ? { reason: row.reason } : {}),
    };
  }

  /** Ask, or ask again after a decline or a changed name. Needs Plus; one open request at a time. */
  async request(userId: string, dto: VerificationRequestInput, today: string): Promise<MyVerification> {
    if ((await this.ai.tierOf(userId, today)) !== 'plus') throw new ForbiddenException({ code: 'PLUS_NEEDED', message: 'Verification is part of Plus.' });
    const current = await this.mine(userId, today);
    if (current.status === 'pending' || current.status === 'approved') {
      throw new ConflictException({ code: 'ALREADY_ASKED', message: current.status === 'pending' ? 'Your request is already waiting for review.' : 'You are already verified.' });
    }
    const name = dto.name.trim();
    if (name.length < 2) throw new BadRequestException('Give the name you are known by.');
    const links = [...new Set(dto.links.map((link) => link.trim()))];
    const note = dto.note?.trim();
    await this.rows.updateOne(
      { userId },
      { $set: { name, links, status: 'pending', requestedAt: new Date(), ...(note ? { note } : {}) }, $unset: { reason: '', decidedAt: '', ...(note ? {} : { note: '' }) } },
      { upsert: true },
    );
    return this.mine(userId, today);
  }

  /** Withdraw a request, or give the mark up: the row and the approval both go. */
  async withdraw(userId: string, today: string): Promise<MyVerification> {
    await this.rows.deleteOne({ userId });
    await this.social.setVerified(userId, false);
    return this.mine(userId, today);
  }

  /** The owner's list: requests waiting, oldest first, beside the profile they are for. */
  async pending(developerId: string): Promise<VerificationReview[]> {
    this.access.requireDeveloper(developerId);
    const rows = await this.rows.find({ status: 'pending' }).sort({ requestedAt: 1 }).limit(100).lean();
    const facts = await this.social.verificationFacts(rows.map((row) => row.userId));
    return rows.map((row) => ({
      userId: row.userId,
      displayName: facts.get(row.userId)?.displayName ?? '',
      username: facts.get(row.userId)?.username ?? '',
      name: row.name,
      links: row.links,
      ...(row.note ? { note: row.note } : {}),
      requestedAt: row.requestedAt.toISOString(),
    }));
  }

  /** The owner approves or declines a waiting request. Declining says why, to the person. */
  async decide(developerId: string, userId: string, dto: { approve: boolean; reason?: string }): Promise<{ status: 'approved' | 'declined' }> {
    this.access.requireDeveloper(developerId);
    if (!isValidObjectId(userId)) throw new NotFoundException({ code: 'NO_REQUEST', message: 'There is no request waiting for that account.' });
    const status = dto.approve ? ('approved' as const) : ('declined' as const);
    const reason = dto.approve ? undefined : dto.reason?.trim();
    const changed = await this.rows.updateOne(
      { userId, status: 'pending' },
      { $set: { status, decidedAt: new Date(), ...(reason ? { reason } : {}) }, ...(reason ? {} : { $unset: { reason: '' } }) },
    );
    if (!changed.matchedCount) throw new NotFoundException({ code: 'NO_REQUEST', message: 'There is no request waiting for that account.' });
    await this.social.setVerified(userId, dto.approve);
    return { status };
  }

  /** The owner takes a mark back (the account turned out not to be who it said). */
  async revoke(developerId: string, userId: string): Promise<{ status: 'declined' }> {
    this.access.requireDeveloper(developerId);
    await this.rows.updateOne({ userId, status: 'approved' }, { $set: { status: 'declined', decidedAt: new Date(), reason: 'Verification was removed.' } });
    await this.social.setVerified(userId, false);
    return { status: 'declined' };
  }
}

/** Closed to pages: a page is not a person to verify. */
@Controller('verification')
export class VerificationController {
  constructor(private readonly verification: VerificationService) {}

  @AsPerson()
  @Get()
  mine(@CurrentUser('userId') userId: string, @Today() today: string) {
    return this.verification.mine(userId, today);
  }

  @AsPerson()
  @Post()
  @HttpCode(200)
  request(@CurrentUser('userId') userId: string, @Body() dto: RequestDto, @Today() today: string) {
    return this.verification.request(userId, dto, today);
  }

  @AsPerson()
  @Delete()
  withdraw(@CurrentUser('userId') userId: string, @Today() today: string) {
    return this.verification.withdraw(userId, today);
  }

  @AsPerson()
  @Get('admin')
  pending(@CurrentUser('userId') userId: string) {
    return this.verification.pending(userId);
  }

  @AsPerson()
  @Put('admin/:userId')
  decide(@CurrentUser('userId') userId: string, @Param('userId') target: string, @Body() dto: DecideDto) {
    return this.verification.decide(userId, target, dto);
  }

  @AsPerson()
  @Delete('admin/:userId')
  revoke(@CurrentUser('userId') userId: string, @Param('userId') target: string) {
    return this.verification.revoke(userId, target);
  }
}

@Module({
  imports: [MongooseModule.forFeature([{ name: VerificationRow.name, schema: VerificationSchema }]), SocialModule, AiCoreModule],
  controllers: [VerificationController],
  providers: [VerificationService],
})
export class VerificationModule {}
