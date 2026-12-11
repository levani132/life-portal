import { Body, ConflictException, Controller, Get, HttpCode, Injectable, NotFoundException, Post, Put } from '@nestjs/common';
import { InjectModel, Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { ArrayMaxSize, IsArray, IsBoolean, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import type { Model } from 'mongoose';
import {
  CREATOR_BONUS_RATE_DEFAULT_BP,
  type CreatorBonusCreator,
  type CreatorBonusCrossCheck,
  type CreatorBonusHold,
  type CreatorBonusList,
  type CreatorBonusTotals,
  type CreatorBonusMarkInput,
  type CreatorBonusRateInput,
  type CreatorBonusSent,
  type TrybeUnavailable,
  creatorBonusHoldText,
} from '@life-portal/shared-types';
import { AccessService } from '../access/access.module';
import { AsPerson } from '../auth/acting';
import { CurrentUser } from '../auth/current-user.decorator';
import { TrybeService } from '../billing/trybe';
import { BONUS_PAYMENT_ID_PATTERN } from '../billing/trybe-rules';
import { Today } from '../common/today';
import { bonusLines, crossCheckHold, crossCheckRange, expectedCredits, sameLine, type BonusCreatorFacts, type BonusInput, type BonusResult } from './creator-bonus-rules';
import { TrybeBrandClient, trybeFailed } from './trybe-brand';

/**
 * LP-331: Manual Bonuses. Trybe credits a payment only within 7 days of the customer's last click,
 * so most renewals (and the first payment after the 7-day trial) earn the creator nothing there.
 * The developer pays the rest by hand in Trybe (Send Bonus) from the list worked out here, then
 * marks it as sent, so nothing is paid twice. Paying a creator outside Trybe is not allowed.
 *
 * `creator_bonuses` records what was sent: about creators, not about a customer (no account id;
 * the payments are named by their `trybe_orders` row id or, LP-341, their `code_payments` id
 * `nv_…`, never a provider id). Kept when an account is deleted
 * (ACCOUNT_PLAN). A payment's row id is unique across bonuses, so two presses cannot both pay it.
 */
@Schema({ collection: 'creator_bonuses', timestamps: true, versionKey: false })
export class CreatorBonusRow {
  /** The browser's id for the press that sent it: a repeat answers the same row. */
  @Prop({ required: true, unique: true }) requestId!: string;
  /** Trybe's creator id. */
  @Prop({ required: true, index: true }) creatorId!: string;
  @Prop({ required: true }) creatorName!: string;
  /** YYYY-MM it was sent in. */
  @Prop({ required: true }) period!: string;
  @Prop({ required: true }) currency!: string;
  /** What was sent, in minor units of `currency`. */
  @Prop({ required: true }) amountCents!: number;
  /** The commission before refunds were taken off. */
  @Prop({ required: true }) grossCents!: number;
  /** The commission rate it was worked out at (basis points). */
  @Prop({ required: true }) rateBp!: number;
  /** The rows it covered (`trybe_orders` ids, `code_payments` ids): payments, and refunds of them made before it was sent. */
  @Prop({ type: [String], required: true }) paymentIds!: string[];
  /** How many of `paymentIds` are payments (the rest are refunds folded into them). */
  @Prop({ required: true }) paymentCount!: number;
  /** Refunds of payments an earlier bonus covered, taken off this one. */
  @Prop({ type: [Object], default: [] }) deductions!: { id: string; cents: number }[];
  @Prop({ required: true }) sentAt!: Date;
  /** The developer who marked it. */
  @Prop({ required: true }) sentBy!: string;
  /** LP-333: it was held (`CreatorBonusHold.why`) and the developer confirmed it anyway. */
  @Prop({ type: String }) heldWhy?: CreatorBonusHold['why'];
}
export const CreatorBonusSchema = SchemaFactory.createForClass(CreatorBonusRow);
CreatorBonusSchema.index({ paymentIds: 1 }, { unique: true });

/** One row: the commission rate for bonuses, developer only. */
@Schema({ collection: 'creator_settings', timestamps: true, versionKey: false })
export class CreatorSettingsRow {
  @Prop({ required: true, unique: true }) key!: string;
  @Prop({ required: true }) bonusRateBp!: number;
  @Prop() updatedBy?: string;
}
export const CreatorSettingsSchema = SchemaFactory.createForClass(CreatorSettingsRow);

export class MarkBonusDto implements CreatorBonusMarkInput {
  @IsString() @MaxLength(100) creatorId!: string;
  @Matches(/^[A-Z]{3}$/) currency!: string;
  @Matches(/^[A-Za-z0-9_-]{8,64}$/) requestId!: string;
  /** `trybe_orders` row ids, or `code_payments` ids (`nv_…`, LP-341). */
  @IsArray() @ArrayMaxSize(5000) @Matches(BONUS_PAYMENT_ID_PATTERN, { each: true }) paymentIds!: string[];
  @IsInt() @Min(0) amountCents!: number;
  @IsOptional() @IsBoolean() acknowledgeMismatch?: boolean;
}
export class BonusRateDto implements CreatorBonusRateInput {
  @IsInt() @Min(0) @Max(10_000) rateBp!: number;
}

const changed = () => new ConflictException({ code: 'LIST_CHANGED', message: 'The list changed since it was loaded. Reload it and check the amount again.' });

@Injectable()
export class CreatorBonusesService {
  constructor(
    @InjectModel(CreatorBonusRow.name) private readonly bonuses: Model<CreatorBonusRow>,
    @InjectModel(CreatorSettingsRow.name) private readonly settings: Model<CreatorSettingsRow>,
    private readonly access: AccessService,
    private readonly orders: TrybeService,
    private readonly trybe: TrybeBrandClient,
  ) {}

  async rateBp(): Promise<number> {
    const row = await this.settings.findOne({ key: 'main' }).lean();
    return row?.bonusRateBp ?? CREATOR_BONUS_RATE_DEFAULT_BP;
  }

  async setRate(developerId: string, rateBp: number): Promise<{ rateBp: number }> {
    this.access.requireDeveloper(developerId);
    await this.settings.updateOne({ key: 'main' }, { $set: { bonusRateBp: rateBp, updatedBy: developerId } }, { upsert: true });
    return { rateBp };
  }

  /** The bonuses as they stand now, and why a creator could not be named. */
  private async compute(now: Date): Promise<{ result: BonusResult; facts: Omit<BonusInput, 'sent' | 'rateBp' | 'now'>; rateBp: number; codesUnavailable?: TrybeUnavailable; codesPartial?: boolean }> {
    const [facts, sent, rateBp] = await Promise.all([
      this.orders.bonusFacts(),
      this.bonuses.find({}).select('creatorId currency rateBp paymentIds deductions').lean(),
      this.rateBp(),
    ]);
    let creators: Record<string, { id: string; name: string }> = {};
    let codesUnavailable: TrybeUnavailable | undefined;
    let codesPartial = false;
    if (facts.payments.length) {
      const answer = await this.trybe.codeCreators();
      if (trybeFailed(answer)) codesUnavailable = answer.reason;
      else {
        const body = (answer as { body: { codes: Record<string, { id: string; name: string }>; partial: boolean } }).body;
        creators = body.codes;
        codesPartial = body.partial;
      }
    }
    const known = { payments: facts.payments, clicks: facts.clicks, later: facts.later, creators };
    const result = bonusLines({ ...known, sent, rateBp, now });
    return { result, facts: known, rateBp, ...(codesUnavailable ? { codesUnavailable } : {}), ...(codesPartial ? { codesPartial } : {}) };
  }

  /**
   * LP-333: Trybe's creator performance over the days of the creator's listed payments, beside
   * what we expect it credited (payments within 7 days of a click we know), and whether that holds
   * the bonus. Nothing to compare when nothing is listed.
   */
  private async crossCheck(creator: BonusCreatorFacts, facts: Omit<BonusInput, 'sent' | 'rateBp' | 'now'>, today: string): Promise<{ trybe?: CreatorBonusCrossCheck; held?: CreatorBonusHold }> {
    const range = crossCheckRange(today, creator.lines.flatMap((line) => line.payments.map((payment) => payment.paidAt)));
    if (!range) return {};
    const expected = expectedCredits(facts, creator.creatorId, range.start, range.end);
    const base = { ...range, expectedConversions: expected.conversions, expectedGmv: expected.gmv };
    const answer = await this.trybe.performance(creator.creatorId, range.start, range.end);
    if (trybeFailed(answer)) return { trybe: { ...base, unavailable: answer.reason }, held: { why: 'unavailable' } };
    const figures = (answer as { body: { figures: { earningsCents: number; trybeConversions: number; trybeGmvCents: number } } }).body.figures;
    const trybe: CreatorBonusCrossCheck = { ...base, earningsCents: figures.earningsCents, trybeConversions: figures.trybeConversions, trybeGmvCents: figures.trybeGmvCents };
    const held = crossCheckHold(expected, trybe);
    return { trybe, ...(held ? { held } : {}) };
  }

  /**
   * LP-332: each creator's bonus figures for Menu → Creators → Performance: settled and owed now,
   * still waiting, and sent, per currency. The caller has checked the developer.
   */
  async totals(now = new Date()): Promise<Record<string, CreatorBonusTotals>> {
    const [{ result }, sent] = await Promise.all([
      this.compute(now),
      this.bonuses.aggregate<{ _id: { creatorId: string; currency: string }; cents: number }>([{ $group: { _id: { creatorId: '$creatorId', currency: '$currency' }, cents: { $sum: '$amountCents' } } }]),
    ]);
    const out: Record<string, CreatorBonusTotals> = {};
    const of = (creatorId: string) => (out[creatorId] ??= { owed: [], waiting: [], sent: [] });
    for (const creator of result.creators) {
      for (const line of creator.lines) {
        if (line.amountCents > 0) of(creator.creatorId).owed.push({ currency: line.currency, cents: line.amountCents });
        if (line.waiting.commissionCents > 0) of(creator.creatorId).waiting.push({ currency: line.currency, cents: line.waiting.commissionCents });
      }
    }
    for (const row of sent) if (row.cents > 0) of(row._id.creatorId).sent.push({ currency: row._id.currency, cents: row.cents });
    for (const totals of Object.values(out)) for (const list of [totals.owed, totals.waiting, totals.sent]) list.sort((a, b) => a.currency.localeCompare(b.currency));
    return out;
  }

  /** LP-332: one creator's bonuses marked as sent, newest first (at most 100). */
  async historyOf(creatorId: string): Promise<CreatorBonusSent[]> {
    const rows = await this.bonuses.find({ creatorId }).sort({ sentAt: -1 }).limit(100).lean();
    return rows.map(sentView);
  }

  async list(developerId: string, today: string, now = new Date()): Promise<CreatorBonusList> {
    this.access.requireDeveloper(developerId);
    const [{ result, facts, rateBp, codesUnavailable, codesPartial }, history] = await Promise.all([
      this.compute(now),
      this.bonuses.find({}).sort({ sentAt: -1 }).limit(20).lean(),
    ]);
    const creators: CreatorBonusCreator[] = await Promise.all(
      result.creators.map(async (creator) => {
        const { trybe, held } = await this.crossCheck(creator, facts, today);
        return {
          creatorId: creator.creatorId,
          name: creator.name,
          lines: creator.lines.map(({ foldedRefundIds: _folded, ...line }) => line),
          ...(trybe ? { trybe } : {}),
          ...(held ? { held } : {}),
        };
      }),
    );
    return {
      rateBp,
      creators,
      unknownCodes: result.unknownCodes,
      credited: result.credited,
      ...(codesUnavailable ? { codesUnavailable } : {}),
      ...(codesPartial ? { codesPartial } : {}),
      history: history.map(sentView),
    };
  }

  /**
   * One creator's line in one currency, sent in Trybe by the developer. It must still be exactly
   * what the list showed (same payments, same amount), or nothing is recorded (409 LIST_CHANGED).
   * LP-333: a held line (Trybe credited more than we expected, or could not be read) needs
   * `acknowledgeMismatch`, or nothing is recorded (409 BONUS_HELD).
   */
  async markSent(developerId: string, input: CreatorBonusMarkInput, today: string, now = new Date()): Promise<CreatorBonusSent> {
    this.access.requireDeveloper(developerId);
    const replay = await this.bonuses.findOne({ requestId: input.requestId }).lean();
    if (replay) {
      if (replay.creatorId !== input.creatorId || replay.currency !== input.currency) throw changed();
      return sentView(replay);
    }
    const { result, facts, rateBp } = await this.compute(now);
    const creator = result.creators.find((item) => item.creatorId === input.creatorId);
    if (!creator) throw new NotFoundException({ code: 'NO_BONUS', message: 'Nothing is owed to that creator now.' });
    const line = creator.lines.find((item) => item.currency === input.currency);
    if (!sameLine(line, input.paymentIds, input.amountCents) || !line) throw changed();
    const { held } = await this.crossCheck(creator, facts, today);
    if (held && input.acknowledgeMismatch !== true) throw new ConflictException({ code: 'BONUS_HELD', message: creatorBonusHoldText(held), held });
    try {
      const row = await this.bonuses.create({
        requestId: input.requestId,
        creatorId: creator.creatorId,
        creatorName: creator.name,
        period: today.slice(0, 7),
        currency: line.currency,
        amountCents: line.amountCents,
        grossCents: line.grossCents,
        rateBp,
        paymentIds: [...line.payments.map((payment) => payment.id), ...line.foldedRefundIds],
        paymentCount: line.payments.length,
        deductions: line.deductions.map(({ id, cents }) => ({ id, cents })),
        sentAt: now,
        sentBy: developerId,
        ...(held ? { heldWhy: held.why } : {}),
      });
      return sentView(row.toObject());
    } catch (error) {
      if ((error as { code?: number })?.code !== 11000) throw error;
      const again = await this.bonuses.findOne({ requestId: input.requestId }).lean();
      if (again) return sentView(again);
      // Another press recorded one of these payments first.
      throw changed();
    }
  }
}

function sentView(row: CreatorBonusRow & { _id: unknown }): CreatorBonusSent {
  return {
    id: String(row._id),
    creatorId: row.creatorId,
    creatorName: row.creatorName,
    period: row.period,
    currency: row.currency,
    amountCents: row.amountCents,
    payments: row.paymentCount,
    sentAt: new Date(row.sentAt).toISOString(),
    ...(row.heldWhy ? { heldWhy: row.heldWhy } : {}),
  };
}

/** Developer only; closed to pages like the rest of Menu → Creators. */
@AsPerson()
@Controller('creators/admin/bonuses')
export class CreatorBonusesController {
  constructor(private readonly bonuses: CreatorBonusesService) {}

  @Get() list(@CurrentUser('userId') userId: string, @Today() today: string) {
    return this.bonuses.list(userId, today);
  }
  @Post('sent') @HttpCode(200) markSent(@CurrentUser('userId') userId: string, @Body() dto: MarkBonusDto, @Today() today: string) {
    return this.bonuses.markSent(userId, dto, today);
  }
  @Put('rate') setRate(@CurrentUser('userId') userId: string, @Body() dto: BonusRateDto) {
    return this.bonuses.setRate(userId, dto.rateBp);
  }
}
