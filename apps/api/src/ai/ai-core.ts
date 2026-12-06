import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Inject, Injectable, Logger, OnModuleInit, Param, Post, Put } from '@nestjs/common';
import { InjectModel, Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { IsBoolean, IsInt, IsObject, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { isValidObjectId, type Model } from 'mongoose';
import {
  AI_EFFORTS,
  type AiEffort,
  AI_TIERS,
  MEAL_GUESS_MODELS,
  PLUS_PRICE_DEFAULT,
  type AiEconomics,
  type AiSettings,
  type AiSettingsChange,
  type AiSettingsView,
  type AiTier,
  type AiTierSettings,
  type AiUsageMe,
  type EntitlementSource,
  type MealGuessModel,
  type MealGuessProvider,
  type MyPlan,
} from '@life-portal/shared-types';
import { effectiveTier, netRevenueCents, nextMonthStart, offerTrialNow, trialEnd, usageWarning, type EntitlementFacts, type UsageWarning } from '@life-portal/shared-domain';
import { AccessService } from '../access/access.module';
import { AsPerson } from '../auth/acting';
import { CurrentUser } from '../auth/current-user.decorator';
import { User } from '../auth/schemas/user.schema';
import { Today } from '../common/today';
import { CONFIG, type AppConfig } from '../config/configuration';
import { NotificationsService } from '../notifications/notifications.service';

/**
 * Spec 053: who is on which tier (entitlements), what each tier gets (the developer's AI
 * settings), and what each person has used this month. Payment providers write entitlements;
 * every AI feature reads the tier and asks `AiUsageService` which model to use and whether there
 * is room. Days are the person's own (`?today=`), like everywhere else.
 */

// ------------------------------------------------------------------ records

@Schema({ collection: 'entitlements', timestamps: true, versionKey: false })
export class EntitlementRow {
  @Prop({ required: true, unique: true }) userId!: string;
  /** Plus from a payment, a store or the developer. */
  @Prop({ type: Object }) plus?: { source: EntitlementSource; until?: string; active: boolean };
  @Prop() trialStartedOn?: string;
  @Prop() trialUntil?: string;
  /** Gentle reminders that a free week is waiting: how many, and the last one's day. */
  @Prop({ default: 0 }) trialOffers!: number;
  @Prop() lastTrialOfferOn?: string;
}
export const EntitlementSchema = SchemaFactory.createForClass(EntitlementRow);

@Schema({ collection: 'ai_settings', timestamps: true, versionKey: false })
export class AiSettingsRow {
  @Prop({ required: true, unique: true }) key!: string;
  @Prop({ type: Object, required: true }) value!: AiSettings;
  @Prop() updatedBy?: string;
}
export const AiSettingsSchema = SchemaFactory.createForClass(AiSettingsRow);

/** Every change to the AI settings: who and what, never a person's data. */
@Schema({ collection: 'ai_settings_log', timestamps: true, versionKey: false })
export class AiSettingsLogRow {
  @Prop({ required: true }) by!: string;
  @Prop({ required: true }) summary!: string;
}
export const AiSettingsLogSchema = SchemaFactory.createForClass(AiSettingsLogRow);

/** One person's AI use in one month. Owned: deleted with the account. */
@Schema({ collection: 'ai_usage', timestamps: true, versionKey: false })
export class AiUsageRow {
  @Prop({ required: true }) userId!: string;
  @Prop({ required: true }) month!: string;
  @Prop({ type: String, required: true }) tier!: AiTier;
  @Prop({ default: 0 }) photos!: number;
  @Prop({ default: 0 }) followUps!: number;
  @Prop({ default: 0 }) chatMessages!: number;
  @Prop({ default: 0 }) chatTokens!: number;
  @Prop({ default: 0 }) photoCostMicros!: number;
  @Prop({ default: 0 }) chatCostMicros!: number;
  /** Spec 058: the chat's cost split by coach (the tier's chat model is the head coach, anything else the assistant). */
  @Prop({ default: 0 }) headCostMicros!: number;
  @Prop({ default: 0 }) assistantCostMicros!: number;
  @Prop({ default: 0 }) failures!: number;
  /** Days this month the person reached the daily photo cap. */
  @Prop({ default: 0 }) capDays!: number;
  @Prop({ type: Object, default: {} }) warned!: Partial<Record<UsageWarning, boolean>>;
}
export const AiUsageSchema = SchemaFactory.createForClass(AiUsageRow);
AiUsageSchema.index({ userId: 1, month: 1 }, { unique: true });
AiUsageSchema.index({ month: 1 });

/** One person's AI on one day, for the daily caps. Owned. */
@Schema({ collection: 'ai_day_counts', timestamps: true, versionKey: false })
export class AiDayCountRow {
  @Prop({ required: true }) userId!: string;
  @Prop({ required: true }) day!: string;
  @Prop({ default: 0 }) photos!: number;
  @Prop({ default: 0 }) followUps!: number;
  @Prop({ default: 0 }) chatMessages!: number;
}
export const AiDayCountSchema = SchemaFactory.createForClass(AiDayCountRow);
AiDayCountSchema.index({ userId: 1, day: 1 }, { unique: true });

/** Calls, tokens and cost by day, model and feature. Holds no person. */
@Schema({ collection: 'ai_daily', timestamps: true, versionKey: false })
export class AiDailyRow {
  @Prop({ required: true }) day!: string;
  @Prop({ required: true }) model!: string;
  @Prop({ type: String, required: true }) feature!: AiFeature;
  @Prop({ default: 0 }) calls!: number;
  @Prop({ default: 0 }) inputTokens!: number;
  @Prop({ default: 0 }) outputTokens!: number;
  @Prop({ default: 0 }) costMicros!: number;
}
export const AiDailySchema = SchemaFactory.createForClass(AiDailyRow);
AiDailySchema.index({ day: 1, model: 1, feature: 1 }, { unique: true });

/** How often people change what the meal guess said, by day and model. Holds no person. */
@Schema({ collection: 'ai_quality', timestamps: true, versionKey: false })
export class AiQualityRow {
  @Prop({ required: true }) day!: string;
  @Prop({ required: true }) model!: string;
  @Prop({ default: 0 }) guesses!: number;
  @Prop({ default: 0 }) itemsShown!: number;
  @Prop({ default: 0 }) itemsRemoved!: number;
  @Prop({ default: 0 }) amountsChanged!: number;
}
export const AiQualitySchema = SchemaFactory.createForClass(AiQualityRow);
AiQualitySchema.index({ day: 1, model: 1 }, { unique: true });

/** `summary` (LP-82): the coach summarising older messages: the person's chat tokens and cost, never a message. */
/** `progress` (spec 055): a paid-Plus analysis of two progress photos; it counts as one photo. */
export type AiFeature = 'photo' | 'followUp' | 'label' | 'chat' | 'summary' | 'progress';

// ------------------------------------------------------------------ defaults

const PLUS: AiTierSettings = {
  photoModel: 'claude-sonnet-5-5',
  photoFallbackModel: 'claude-haiku-5-5',
  chatModel: 'claude-haiku-5-5',
  chatFallbackModel: 'claude-haiku-5-5',
  photosPerMonth: 150,
  photosPerDay: 30,
  followUpsPerDay: 30,
  chatMessagesPerDay: 60,
  chatTokensPerMonth: 3_000_000,
  maxReplyTokens: 700,
  photoEffort: 'low',
  chatEffort: 'low',
  webSearchesPerMessage: 3,
  lookupsPerAnswer: 10,
  budgetMicros: 1_000_000,
  features: { mealGuess: true, questions: true, chat: true, labels: true },
};

/**
 * The starting settings (owner, 2026-11-29/30; LP-53): Plus and the trial get the strong photo
 * model and a cheap chat; Free gets 3 photos a month on the same strong model, so free users see
 * the real quality, and a short chat. Everything is the developer's to change in Menu → AI settings.
 */
export function defaultAiSettings(photoModel?: string): AiSettings {
  const strong = photoModel && MEAL_GUESS_MODELS.some((model) => model.id === photoModel) ? photoModel : PLUS.photoModel;
  const plus = { ...PLUS, photoModel: strong };
  return {
    tiers: {
      trial: { ...plus },
      plus,
      free: {
        ...plus,
        photosPerMonth: 3,
        photosPerDay: 3,
        followUpsPerDay: 5,
        chatMessagesPerDay: 5,
        chatTokensPerMonth: 150_000,
        maxReplyTokens: 400,
        // Free never searches the web: each search costs about a cent.
        webSearchesPerMessage: 0,
        budgetMicros: 50_000,
      },
    },
    providers: { anthropic: { enabled: true, monthlyCapMicros: 50_000_000 }, openai: { enabled: true, monthlyCapMicros: 50_000_000 } },
    trialDays: 7,
    plusPriceCents: { ...PLUS_PRICE_DEFAULT.month },
    plusYearPriceCents: { ...PLUS_PRICE_DEFAULT.year },
  };
}

const monthOf = (day: string) => day.slice(0, 7);
const modelById = (id: string): MealGuessModel | undefined => MEAL_GUESS_MODELS.find((model) => model.id === id);

/** Plain-language differences between two settings, for the history. */
function describeChange(before: AiSettings, after: AiSettings): string {
  const changes: string[] = [];
  for (const tier of AI_TIERS) {
    const a = before.tiers[tier];
    const b = after.tiers[tier];
    for (const key of Object.keys(b) as (keyof AiTierSettings)[]) {
      if (JSON.stringify(a?.[key]) !== JSON.stringify(b[key])) changes.push(`${tier}.${key}: ${JSON.stringify(a?.[key])} → ${JSON.stringify(b[key])}`);
    }
  }
  for (const provider of ['anthropic', 'openai'] as const) {
    if (JSON.stringify(before.providers[provider]) !== JSON.stringify(after.providers[provider])) changes.push(`${provider}: ${JSON.stringify(after.providers[provider])}`);
  }
  if (before.trialDays !== after.trialDays) changes.push(`trialDays: ${before.trialDays} → ${after.trialDays}`);
  if (JSON.stringify(before.plusYearPriceCents) !== JSON.stringify(after.plusYearPriceCents)) changes.push(`plusYearPriceCents: ${JSON.stringify(after.plusYearPriceCents)}`);
  if (JSON.stringify(before.plusPriceCents) !== JSON.stringify(after.plusPriceCents)) changes.push(`plusPriceCents: ${JSON.stringify(after.plusPriceCents)}`);
  return changes.join('; ').slice(0, 2000) || 'No change';
}

/** Settings from a request, checked against the model list and sensible ranges. */
export function checkAiSettings(input: AiSettings): AiSettings {
  const known = new Set(MEAL_GUESS_MODELS.map((model) => model.id));
  const int = (value: unknown, min: number, max: number, field: string) => {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) throw new BadRequestException(`${field} must be a whole number from ${min} to ${max}.`);
    return value;
  };
  // Absent is the default (an older page saving); anything else must be a known level.
  const effort = (value: unknown, field: string): AiEffort => {
    if (value === undefined) return 'low';
    if (!(AI_EFFORTS as readonly unknown[]).includes(value)) throw new BadRequestException(`${field} must be low, medium or high.`);
    return value as AiEffort;
  };
  const tiers = {} as Record<AiTier, AiTierSettings>;
  for (const tier of AI_TIERS) {
    const row = input.tiers?.[tier];
    if (!row) throw new BadRequestException(`Settings for ${tier} are missing.`);
    for (const key of ['photoModel', 'photoFallbackModel', 'chatModel', 'chatFallbackModel'] as const) {
      if (!known.has(row[key])) throw new BadRequestException(`${tier}.${key}: unknown model.`);
    }
    tiers[tier] = {
      photoModel: row.photoModel,
      photoFallbackModel: row.photoFallbackModel,
      chatModel: row.chatModel,
      chatFallbackModel: row.chatFallbackModel,
      photosPerMonth: int(row.photosPerMonth, 0, 10_000, `${tier}.photosPerMonth`),
      photosPerDay: int(row.photosPerDay, 0, 500, `${tier}.photosPerDay`),
      followUpsPerDay: int(row.followUpsPerDay, 0, 500, `${tier}.followUpsPerDay`),
      chatMessagesPerDay: int(row.chatMessagesPerDay, 0, 1000, `${tier}.chatMessagesPerDay`),
      chatTokensPerMonth: int(row.chatTokensPerMonth, 0, 100_000_000, `${tier}.chatTokensPerMonth`),
      maxReplyTokens: int(row.maxReplyTokens, 100, 8000, `${tier}.maxReplyTokens`),
      photoEffort: effort(row.photoEffort, `${tier}.photoEffort`),
      chatEffort: effort(row.chatEffort, `${tier}.chatEffort`),
      webSearchesPerMessage: int(row.webSearchesPerMessage ?? 0, 0, 5, `${tier}.webSearchesPerMessage`),
      lookupsPerAnswer: int(row.lookupsPerAnswer ?? PLUS.lookupsPerAnswer, 1, 30, `${tier}.lookupsPerAnswer`),
      budgetMicros: int(row.budgetMicros, 0, 100_000_000, `${tier}.budgetMicros`),
      features: {
        mealGuess: row.features?.mealGuess !== false,
        questions: row.features?.questions !== false,
        chat: row.features?.chat !== false,
        labels: row.features?.labels !== false,
      },
    };
  }
  const provider = (name: MealGuessProvider) => ({
    enabled: input.providers?.[name]?.enabled !== false,
    monthlyCapMicros: int(input.providers?.[name]?.monthlyCapMicros, 0, 10_000_000_000, `${name}.monthlyCapMicros`),
  });
  return {
    tiers,
    providers: { anthropic: provider('anthropic'), openai: provider('openai') },
    trialDays: int(input.trialDays, 1, 60, 'trialDays'),
    plusPriceCents: { usd: int(input.plusPriceCents?.usd, 0, 100_000, 'plusPriceCents.usd'), eur: int(input.plusPriceCents?.eur, 0, 100_000, 'plusPriceCents.eur') },
    // Absent is the default (an older page saving).
    plusYearPriceCents: input.plusYearPriceCents
      ? { usd: int(input.plusYearPriceCents.usd, 0, 1_000_000, 'plusYearPriceCents.usd'), eur: int(input.plusYearPriceCents.eur, 0, 1_000_000, 'plusYearPriceCents.eur') }
      : { ...PLUS_PRICE_DEFAULT.year },
  };
}

// ------------------------------------------------------------------ services

/** What a feature may do now: the model to use, or why not. */
export interface AiGrant {
  tier: AiTier;
  settings: AiTierSettings;
  model: MealGuessModel;
  /** The month's budget is spent (or the first choice's provider is off): this is the fallback. */
  onStandard: boolean;
  /** Spec 058, chat only: which coach this is, and whether the head coach is resting (back on `until`). */
  coach?: 'head' | 'assistant';
  headResting?: { until?: string };
}

/** Provider keys, as the rest of the AI code knows them. */
export const AI_PROVIDER_KEYS = 'AI_PROVIDER_KEYS';
export type ProviderKeys = () => Record<MealGuessProvider, boolean>;

@Injectable()
export class AiCoreService implements OnModuleInit {
  private readonly logger = new Logger(AiCoreService.name);
  private cache?: { at: number; value: AiSettings };

  constructor(
    @InjectModel(EntitlementRow.name) private readonly entitlements: Model<EntitlementRow>,
    @InjectModel(AiSettingsRow.name) private readonly settingsRows: Model<AiSettingsRow>,
    @InjectModel(AiSettingsLogRow.name) private readonly log: Model<AiSettingsLogRow>,
    @InjectModel(AiUsageRow.name) private readonly usage: Model<AiUsageRow>,
    @InjectModel(AiDayCountRow.name) private readonly dayCounts: Model<AiDayCountRow>,
    @InjectModel(AiDailyRow.name) private readonly daily: Model<AiDailyRow>,
    @InjectModel(AiQualityRow.name) private readonly quality: Model<AiQualityRow>,
    @InjectModel(User.name) private readonly users: Model<User>,
    private readonly access: AccessService,
    private readonly notifications: NotificationsService,
    @Inject(CONFIG) private readonly config: AppConfig,
  ) {}

  onModuleInit() {
    this.notifications.register({
      type: 'aiUsage',
      requires: ['nutrition'],
      windowMs: 0,
      personal: true,
      collapseKey: () => 'aiUsage',
      url: () => '/settings/ai-usage',
    });
  }

  keys(): Record<MealGuessProvider, boolean> {
    return {
      anthropic: !!this.config.anthropicApiKey || this.config.anthropicFederation,
      openai: !!this.config.openaiApiKey,
    };
  }

  // ---- entitlements

  private async facts(userId: string): Promise<EntitlementFacts | undefined> {
    return (await this.entitlements.findOne({ userId }).lean()) ?? undefined;
  }

  async tierOf(userId: string, today: string): Promise<AiTier> {
    return effectiveTier(await this.facts(userId), today);
  }

  async plan(userId: string, today: string): Promise<MyPlan> {
    const [facts, settings] = await Promise.all([this.facts(userId), this.settings()]);
    const tier = effectiveTier(facts, today);
    const until = tier === 'plus' ? facts?.plus?.until : tier === 'trial' ? facts?.trialUntil : undefined;
    return {
      tier,
      ...(tier === 'plus' && facts?.plus ? { source: facts.plus.source } : tier === 'trial' ? { source: 'trial' as const } : {}),
      ...(until ? { until } : {}),
      trialAvailable: !facts?.trialStartedOn && tier === 'free',
      trialDays: settings.trialDays,
      offerTrialNow: offerTrialNow(facts, today),
    };
  }

  /** Payments are set up, so the free week is the start of a subscription and needs a card. */
  private async trialNeedsCard(userId: string): Promise<boolean> {
    if (this.config.paddle || this.config.stripe) return true;
    // Only Paddle's sandbox is set up (LP-94): it is the team's, so only they have a checkout.
    return !!this.config.paddleSandbox && (await this.access.isTeam(userId));
  }

  /**
   * The person opts in to the free week. Once per account; Plus needs none. While payments are
   * not set up it needs no card and renews nothing; once they are (owner, 2026-12-01) it starts
   * only through the checkout (`POST /billing/checkout { trial: true }`), never from here.
   */
  async startTrial(userId: string, today: string): Promise<MyPlan> {
    if (await this.trialNeedsCard(userId)) throw new BadRequestException({ code: 'TRIAL_NEEDS_CARD', message: 'The free week now starts from the checkout.' });
    const settings = await this.settings();
    const facts = await this.facts(userId);
    if (facts?.trialStartedOn) throw new BadRequestException({ code: 'TRIAL_USED', message: 'The free week has already been used on this account.' });
    if (effectiveTier(facts, today) === 'plus') throw new BadRequestException({ code: 'ALREADY_PLUS', message: 'You already have Plus.' });
    await this.entitlements.updateOne({ userId }, { $set: { trialStartedOn: today, trialUntil: trialEnd(today, settings.trialDays) } }, { upsert: true });
    return this.plan(userId, today);
  }

  /** Whether this account's one free week is still unused. */
  async trialUnused(userId: string): Promise<boolean> {
    return !(await this.facts(userId))?.trialStartedOn;
  }

  /**
   * A subscription's free week began (the provider's webhook says `trialing`): the account's one
   * trial is used. The first day wins; `setPaidPlus` has made the row by now.
   */
  async markTrialUsed(userId: string, day: string): Promise<void> {
    await this.entitlements.updateOne({ userId, trialStartedOn: { $exists: false } }, { $set: { trialStartedOn: day } });
  }

  /** The reminder card was shown (or dismissed): counted, so it stays rare. */
  async trialOfferSeen(userId: string, today: string): Promise<MyPlan> {
    await this.entitlements.updateOne({ userId }, { $inc: { trialOffers: 1 }, $set: { lastTrialOfferOn: today } }, { upsert: true });
    return this.plan(userId, today);
  }

  /** Developer: put a person on Plus (testers, friends) or back to their own state. */
  async comp(developerId: string, userId: string, input: { plus: boolean; until?: string }): Promise<MyPlan> {
    this.access.requireDeveloper(developerId);
    if (!isValidObjectId(userId) || !(await this.users.exists({ _id: userId }))) throw new BadRequestException('No such account.');
    if (input.plus) await this.entitlements.updateOne({ userId }, { $set: { plus: { source: 'comp', active: true, ...(input.until ? { until: input.until } : {}) } } }, { upsert: true });
    else await this.entitlements.updateOne({ userId, 'plus.source': 'comp' }, { $unset: { plus: '' } });
    const today = new Date().toISOString().slice(0, 10);
    return this.plan(userId, today);
  }

  /** The developer's look at one person's plan (Menu → People). */
  async planFor(developerId: string, userId: string, today: string): Promise<MyPlan> {
    this.access.requireDeveloper(developerId);
    if (!isValidObjectId(userId)) throw new BadRequestException('No such account.');
    return this.plan(userId, today);
  }

  /** Payment providers' only door (webhooks, later): Plus on or off from a source. */
  async setPaidPlus(userId: string, source: Exclude<EntitlementSource, 'trial' | 'comp'>, active: boolean, until?: string): Promise<void> {
    const plus = { source, active, ...(until ? { until } : {}) };
    if (active) {
      await this.entitlements.updateOne({ userId }, { $set: { plus } }, { upsert: true });
      return;
    }
    // Ending one source never ends Plus that another gave (an App Store subscription, a gift).
    await this.entitlements.updateOne({ userId, $or: [{ plus: { $exists: false } }, { 'plus.source': source }] }, { $set: { plus } });
  }

  // ---- settings

  async settings(): Promise<AiSettings> {
    if (this.cache && Date.now() - this.cache.at < 30_000) return this.cache.value;
    const row = await this.settingsRows.findOne({ key: 'main' }).lean();
    let value = row?.value;
    if (!value) {
      // The model the developer chose for the meal guess before tiers existed becomes the default.
      const legacy = await this.settingsRows.db.collection('meal_guess_settings').findOne({ key: 'main' });
      value = defaultAiSettings(typeof legacy?.['model'] === 'string' ? legacy['model'] : undefined);
    }
    // Settings saved before a field existed get its default.
    value = { ...value, plusYearPriceCents: value.plusYearPriceCents ?? { ...PLUS_PRICE_DEFAULT.year }, tiers: Object.fromEntries(AI_TIERS.map((tier) => [tier, { photoEffort: 'low', chatEffort: 'low', webSearchesPerMessage: tier === 'free' ? 0 : PLUS.webSearchesPerMessage, lookupsPerAnswer: PLUS.lookupsPerAnswer, ...value!.tiers[tier] }])) as AiSettings['tiers'] };
    this.cache = { at: Date.now(), value };
    return value;
  }

  async settingsView(developerId: string, today: string): Promise<AiSettingsView> {
    this.access.requireDeveloper(developerId);
    const [settings, row, history, spend] = await Promise.all([
      this.settings(),
      this.settingsRows.findOne({ key: 'main' }).lean(),
      this.log.find().sort({ createdAt: -1 }).limit(50).lean(),
      this.providerSpend(today),
    ]);
    return {
      ...settings,
      ...(row ? { updatedAt: (row as unknown as { updatedAt: Date }).updatedAt.toISOString(), updatedBy: row.updatedBy } : {}),
      history: history.map((entry): AiSettingsChange => ({ at: (entry as unknown as { createdAt: Date }).createdAt.toISOString(), by: entry.by, summary: entry.summary })),
      providerSpend: spend,
      keys: this.keys(),
    };
  }

  async saveSettings(developerId: string, today: string, input: AiSettings): Promise<AiSettingsView> {
    this.access.requireDeveloper(developerId);
    const next = checkAiSettings(input);
    const before = await this.settings();
    const by = (await this.users.findById(developerId).select('name').lean())?.name ?? 'Developer';
    await this.settingsRows.updateOne({ key: 'main' }, { $set: { value: next, updatedBy: by } }, { upsert: true });
    await this.log.create({ by, summary: describeChange(before, next) });
    this.cache = undefined;
    return this.settingsView(developerId, today);
  }

  // ---- usage

  private async providerSpend(today: string): Promise<Record<MealGuessProvider, number>> {
    const rows = await this.daily.aggregate<{ _id: string; cost: number }>([
      { $match: { day: { $gte: `${monthOf(today)}-01`, $lte: `${monthOf(today)}-31` } } },
      { $group: { _id: '$model', cost: { $sum: '$costMicros' } } },
    ]);
    const spend: Record<MealGuessProvider, number> = { anthropic: 0, openai: 0 };
    for (const row of rows) {
      const model = modelById(row._id);
      if (model) spend[model.provider] += row.cost;
    }
    return spend;
  }

  private providerOpen(model: MealGuessModel | undefined, settings: AiSettings, spend: Record<MealGuessProvider, number>): model is MealGuessModel {
    if (!model) return false;
    const provider = settings.providers[model.provider];
    return this.keys()[model.provider] && provider.enabled && spend[model.provider] < provider.monthlyCapMicros;
  }

  /**
   * The model a feature may use for this person now, and whether it is allowed at all. Refuses
   * past a monthly or daily allowance; past the money budget (or with the first choice's provider
   * off or over its cap) it grants the fallback model instead of refusing.
   */
  async grant(userId: string, today: string, feature: AiFeature, options: { coach?: 'head' | 'assistant' } = {}): Promise<AiGrant> {
    const [settings, tier, row, day, spend] = await Promise.all([
      this.settings(),
      this.tierOf(userId, today),
      this.usage.findOne({ userId, month: monthOf(today) }).lean(),
      this.dayCounts.findOne({ userId, day: today }).lean(),
      this.providerSpend(today),
    ]);
    const tierSettings = settings.tiers[tier];
    // `tier` lets the chat offer Plus to a Free person who ran out (LP-124).
    const limit = (code: string, message: string) => new ForbiddenException({ code, message, tier });
    const free = tier === 'free';
    if (feature === 'chat') {
      if (!tierSettings.features.chat) throw limit('AI_NOT_IN_TIER', 'The AI chat is part of Plus.');
      if ((day?.chatMessages ?? 0) >= tierSettings.chatMessagesPerDay) {
        throw limit('AI_DAY_LIMIT', free ? 'That is today’s free chat. It resets tomorrow, or try Plus to keep talking.' : 'That is today’s chat. It resets tomorrow.');
      }
      if ((row?.chatTokens ?? 0) >= tierSettings.chatTokensPerMonth) {
        throw limit('AI_MONTH_LIMIT', free ? `That is this month’s free chat. It resets on ${nextMonthStart(today)}, or try Plus to keep talking.` : `This month’s chat is used up. It resets on ${nextMonthStart(today)}.`);
      }
    } else if (feature === 'progress') {
      // The owner's rule: paid Plus only, not the free week, and no free try.
      if (tier !== 'plus') throw limit('AI_NOT_IN_TIER', 'Progress analysis is part of Plus.');
      if ((row?.photos ?? 0) >= tierSettings.photosPerMonth) throw limit('AI_MONTH_LIMIT', `This month’s photos are used up. They come back on ${nextMonthStart(today)}.`);
      if ((day?.photos ?? 0) >= tierSettings.photosPerDay) throw limit('AI_DAY_LIMIT', 'That is today’s photos. It resets tomorrow.');
    } else if (feature === 'followUp') {
      if ((day?.followUps ?? 0) >= tierSettings.followUpsPerDay) throw limit('AI_DAY_LIMIT', 'That is a lot of corrections today. Adjust the amounts by hand; it resets tomorrow.');
    } else {
      if (!tierSettings.features[feature === 'label' ? 'labels' : 'mealGuess']) throw limit('AI_NOT_IN_TIER', 'Reading photos is part of Plus.');
      if ((row?.photos ?? 0) >= tierSettings.photosPerMonth) {
        throw limit('AI_MONTH_LIMIT', free ? `That is this month’s free photos. They come back on ${nextMonthStart(today)}, or try Plus for more.` : `This month’s photos are used up. They come back on ${nextMonthStart(today)}.`);
      }
      if ((day?.photos ?? 0) >= tierSettings.photosPerDay) throw limit('AI_DAY_LIMIT', 'That is today’s photos. Search for the rest; it resets tomorrow.');
    }
    const spent = (row?.photoCostMicros ?? 0) + (row?.chatCostMicros ?? 0);
    const overBudget = spent >= tierSettings.budgetMicros;
    const first = modelById(feature === 'chat' ? tierSettings.chatModel : tierSettings.photoModel);
    const fallback = modelById(feature === 'chat' ? tierSettings.chatFallbackModel : tierSettings.photoFallbackModel);
    if (feature === 'chat') {
      // Spec 058: the head coach answers unless it is resting (the month's budget is spent, or its
      // provider is off) or the person asked for the assistant; the assistant is the fallback.
      const headOpen = !overBudget && this.providerOpen(first, settings, spend);
      const headResting = headOpen ? undefined : overBudget ? { until: nextMonthStart(today) } : {};
      if (headOpen && options.coach !== 'assistant') return { tier, settings: tierSettings, model: first, onStandard: false, coach: 'head' };
      if (this.providerOpen(fallback, settings, spend)) return { tier, settings: tierSettings, model: fallback, onStandard: !headOpen, coach: 'assistant', ...(headResting ? { headResting } : {}) };
      if (headOpen) return { tier, settings: tierSettings, model: first, onStandard: false, coach: 'head' };
      throw new ForbiddenException({ code: 'AI_OFF', message: 'The AI is resting for a moment. Search instead; it will be back soon.' });
    }
    if (!overBudget && this.providerOpen(first, settings, spend)) return { tier, settings: tierSettings, model: first, onStandard: false };
    if (this.providerOpen(fallback, settings, spend)) return { tier, settings: tierSettings, model: fallback, onStandard: true };
    throw new ForbiddenException({ code: 'AI_OFF', message: 'The AI is resting for a moment. Search instead; it will be back soon.' });
  }

  /**
   * After a call: counts and cost for the person (month and day), the no-person daily totals,
   * and a usage warning when one is due. Never awaited by the feature; never throws.
   */
  async record(userId: string, today: string, feature: AiFeature, model: MealGuessModel, usage: { inputTokens: number; outputTokens: number; costMicros: number; meteredTokens?: number }, failed = false, coach?: 'head' | 'assistant'): Promise<void> {
    try {
      const tier = await this.tierOf(userId, today);
      const month = monthOf(today);
      const inc: Record<string, number> = {};
      const dayInc: Record<string, number> = {};
      if (failed) inc['failures'] = 1;
      else if (feature === 'chat' || feature === 'summary') {
        // Spec 058: tokens weighted by price, so a cached re-read counts as what it costs.
        inc['chatTokens'] = usage.meteredTokens ?? usage.inputTokens + usage.outputTokens;
        inc['chatCostMicros'] = usage.costMicros;
        const head = coach ? coach === 'head' : model.id === (await this.settings()).tiers[tier].chatModel;
        inc[head ? 'headCostMicros' : 'assistantCostMicros'] = usage.costMicros;
        if (feature === 'chat') {
          inc['chatMessages'] = 1;
          dayInc['chatMessages'] = 1;
        }
      } else {
        inc[feature === 'followUp' ? 'followUps' : 'photos'] = 1;
        inc['photoCostMicros'] = usage.costMicros;
        dayInc[feature === 'followUp' ? 'followUps' : 'photos'] = 1;
      }
      const row = await this.usage.findOneAndUpdate({ userId, month }, { $inc: inc, $set: { tier } }, { upsert: true, returnDocument: 'after' }).lean();
      if (Object.keys(dayInc).length) {
        const day = await this.dayCounts.findOneAndUpdate({ userId, day: today }, { $inc: dayInc }, { upsert: true, returnDocument: 'after' }).lean();
        const settings = (await this.settings()).tiers[tier];
        if (feature === 'photo' && day && day.photos === settings.photosPerDay) await this.usage.updateOne({ userId, month }, { $inc: { capDays: 1 } });
      }
      if (!failed) {
        await this.daily.updateOne(
          { day: today, model: model.id, feature },
          { $inc: { calls: 1, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, costMicros: usage.costMicros } },
          { upsert: true },
        );
        if (row) await this.warnIfDue(userId, today, tier, row);
      }
    } catch (error) {
      this.logger.warn(`Could not record AI use: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** Calls counted in the day's totals only (the developer's comparisons). Never throws. */
  async recordDaily(today: string, model: MealGuessModel, feature: AiFeature, usage: { inputTokens: number; outputTokens: number; costMicros: number }): Promise<void> {
    try {
      await this.daily.updateOne(
        { day: today, model: model.id, feature },
        { $inc: { calls: 1, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, costMicros: usage.costMicros } },
        { upsert: true },
      );
    } catch (error) {
      this.logger.warn(`Could not record AI use: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** Totals by model since a day (the comparison page's "last 30 days"). */
  dailyTotals(since: string) {
    return this.daily.aggregate<{ _id: string; calls: number; inputTokens: number; outputTokens: number; costMicros: number }>([
      { $match: { day: { $gte: since } } },
      { $group: { _id: '$model', calls: { $sum: '$calls' }, inputTokens: { $sum: '$inputTokens' }, outputTokens: { $sum: '$outputTokens' }, costMicros: { $sum: '$costMicros' } } },
    ]);
  }

  /** How much of the month is used, 0 to 1+: the larger of photos and chat. */
  private usedShare(row: Pick<AiUsageRow, 'photos' | 'chatTokens'>, settings: AiTierSettings): number {
    const photos = settings.photosPerMonth > 0 ? row.photos / settings.photosPerMonth : 0;
    const chat = settings.features.chat && settings.chatTokensPerMonth > 0 ? row.chatTokens / settings.chatTokensPerMonth : 0;
    return Math.max(photos, chat);
  }

  private async warnIfDue(userId: string, today: string, tier: AiTier, row: AiUsageRow): Promise<void> {
    const settings = (await this.settings()).tiers[tier];
    const warning = usageWarning(this.usedShare(row, settings), today, row.warned ?? {});
    if (!warning) return;
    // Marked first, so two calls at once send one notification.
    const marked = await this.usage.updateOne({ userId, month: row.month, [`warned.${warning}`]: { $ne: true } }, { $set: { [`warned.${warning}`]: true } });
    if (marked.modifiedCount) void this.notifications.remind({ type: 'aiUsage', recipientId: userId, targetId: warning });
  }

  /** Menu → AI this month. */
  async usageMe(userId: string, today: string): Promise<AiUsageMe> {
    const [plan, settings, row] = await Promise.all([this.plan(userId, today), this.settings(), this.usage.findOne({ userId, month: monthOf(today) }).lean()]);
    const tierSettings = settings.tiers[plan.tier];
    const spent = (row?.photoCostMicros ?? 0) + (row?.chatCostMicros ?? 0);
    return {
      tier: plan.tier,
      month: monthOf(today),
      resetsOn: nextMonthStart(today),
      photos: { used: row?.photos ?? 0, limit: tierSettings.photosPerMonth },
      ...(tierSettings.features.chat ? { chat: { usedShare: Math.min(1, (row?.chatTokens ?? 0) / Math.max(1, tierSettings.chatTokensPerMonth)) } } : {}),
      onStandard: spent >= tierSettings.budgetMicros,
      plan,
    };
  }

  /** The review sheet says how much the person changed (no content, no person). */
  async feedback(today: string, input: { model: string; itemsShown: number; itemsRemoved: number; amountsChanged: number }): Promise<void> {
    if (!modelById(input.model)) return;
    await this.quality.updateOne(
      { day: today, model: input.model },
      { $inc: { guesses: 1, itemsShown: input.itemsShown, itemsRemoved: input.itemsRemoved, amountsChanged: input.amountsChanged } },
      { upsert: true },
    );
  }

  // ---- economics (developer)

  async economics(developerId: string, today: string): Promise<AiEconomics> {
    this.access.requireDeveloper(developerId);
    const month = monthOf(today);
    const settings = await this.settings();
    const [people, entitlements, usage, spend, quality] = await Promise.all([
      this.users.countDocuments({ kind: { $ne: 'page' } }),
      this.entitlements.find().lean(),
      this.usage.find({ month }).lean(),
      this.providerSpend(today),
      this.quality.aggregate<{ _id: string; guesses: number; itemsShown: number; itemsRemoved: number; amountsChanged: number }>([
        { $match: { day: { $gte: `${month}-01`, $lte: `${month}-31` } } },
        { $group: { _id: '$model', guesses: { $sum: '$guesses' }, itemsShown: { $sum: '$itemsShown' }, itemsRemoved: { $sum: '$itemsRemoved' }, amountsChanged: { $sum: '$amountsChanged' } } },
      ]),
    ]);
    const tierOfUser = new Map(entitlements.map((row) => [row.userId, effectiveTier(row, today)]));
    const countIn = (tier: AiTier) => (tier === 'free' ? people - [...tierOfUser.values()].filter((value) => value !== 'free').length : [...tierOfUser.values()].filter((value) => value === tier).length);
    const tiers = AI_TIERS.map((tier) => {
      const rows = usage.filter((row) => row.tier === tier);
      const costs = rows.map((row) => row.photoCostMicros + row.chatCostMicros).sort((a, b) => b - a);
      const paid = entitlements.filter((row) => tier === 'plus' && effectiveTier(row, today) === 'plus' && row.plus && row.plus.source !== 'comp');
      return {
        tier,
        people: countIn(tier),
        active: rows.length,
        paying: paid.length,
        revenueCents: paid.reduce((sum, row) => sum + netRevenueCents(settings.plusPriceCents.usd, row.plus!.source), 0),
        photoCostMicros: rows.reduce((sum, row) => sum + row.photoCostMicros, 0),
        chatCostMicros: rows.reduce((sum, row) => sum + row.chatCostMicros, 0),
        headCostMicros: rows.reduce((sum, row) => sum + (row.headCostMicros ?? 0), 0),
        assistantCostMicros: rows.reduce((sum, row) => sum + (row.assistantCostMicros ?? 0), 0),
        averageCostMicros: rows.length ? Math.round(costs.reduce((a, b) => a + b, 0) / rows.length) : 0,
        worst5CostMicros: costs.length ? costs[Math.min(costs.length - 1, Math.floor(costs.length * 0.05))] : 0,
      };
    });
    const names = new Map(
      (await this.users.find({ _id: { $in: usage.filter((row) => isValidObjectId(row.userId)).map((row) => row.userId) } }).select('name').lean()).map((user) => [String(user._id), user.name]),
    );
    const flagged = usage
      .map((row) => {
        const tierSettings = settings.tiers[row.tier] ?? settings.tiers.free;
        const cost = row.photoCostMicros + row.chatCostMicros;
        const flags = [
          ...(cost >= tierSettings.budgetMicros ? ['over budget'] : []),
          ...(row.capDays >= 3 ? [`daily cap on ${row.capDays} days`] : []),
          ...(row.failures >= 10 ? [`${row.failures} failed calls`] : []),
        ];
        return { userId: row.userId, name: names.get(row.userId) ?? 'Unknown', tier: row.tier, costMicros: cost, photos: row.photos, chatMessages: row.chatMessages, failures: row.failures, flags };
      })
      .sort((a, b) => b.flags.length - a.flags.length || b.costMicros - a.costMicros)
      .slice(0, 25);
    return {
      month,
      tiers,
      providers: spend,
      quality: quality.map(({ _id, ...rest }) => ({ model: _id, ...rest })).sort((a, b) => b.guesses - a.guesses),
      people: flagged,
    };
  }
}

// ------------------------------------------------------------------ routes

class CompDto {
  @IsBoolean() plus!: boolean;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) until?: string;
}
class FeedbackDto {
  @IsString() @MaxLength(60) model!: string;
  @IsInt() @Min(0) @Max(25) itemsShown!: number;
  @IsInt() @Min(0) @Max(25) itemsRemoved!: number;
  @IsInt() @Min(0) @Max(25) amountsChanged!: number;
}
class AiSettingsDto {
  @IsObject() tiers!: AiSettings['tiers'];
  @IsObject() providers!: AiSettings['providers'];
  @IsInt() trialDays!: number;
  @IsObject() plusPriceCents!: AiSettings['plusPriceCents'];
  @IsOptional() @IsObject() plusYearPriceCents?: AiSettings['plusYearPriceCents'];
}

@Controller('ai')
export class AiCoreController {
  constructor(private readonly ai: AiCoreService) {}

  @Get('plan')
  plan(@CurrentUser('userId') userId: string, @Today() today: string) {
    return this.ai.plan(userId, today);
  }

  @Post('plan/trial')
  @HttpCode(200)
  startTrial(@CurrentUser('userId') userId: string, @Today() today: string) {
    return this.ai.startTrial(userId, today);
  }

  @Post('plan/trial-offer-seen')
  @HttpCode(200)
  trialOfferSeen(@CurrentUser('userId') userId: string, @Today() today: string) {
    return this.ai.trialOfferSeen(userId, today);
  }

  @Get('usage')
  usage(@CurrentUser('userId') userId: string, @Today() today: string) {
    return this.ai.usageMe(userId, today);
  }

  @Post('feedback')
  @HttpCode(204)
  async feedback(@Today() today: string, @Body() dto: FeedbackDto) {
    await this.ai.feedback(today, dto);
  }

  @AsPerson()
  @Get('admin/settings')
  settings(@CurrentUser('userId') userId: string, @Today() today: string) {
    return this.ai.settingsView(userId, today);
  }

  @AsPerson()
  @Put('admin/settings')
  saveSettings(@CurrentUser('userId') userId: string, @Today() today: string, @Body() dto: AiSettingsDto) {
    return this.ai.saveSettings(userId, today, dto as AiSettings);
  }

  @AsPerson()
  @Get('admin/economics')
  economics(@CurrentUser('userId') userId: string, @Today() today: string) {
    return this.ai.economics(userId, today);
  }

  @AsPerson()
  @Get('admin/plus/:userId')
  planFor(@CurrentUser('userId') developerId: string, @Param('userId') userId: string, @Today() today: string) {
    return this.ai.planFor(developerId, userId, today);
  }

  @AsPerson()
  @Put('admin/plus/:userId')
  comp(@CurrentUser('userId') developerId: string, @Param('userId') userId: string, @Body() dto: CompDto) {
    return this.ai.comp(developerId, userId, dto);
  }
}

export const AI_CORE_MODELS = [
  { name: EntitlementRow.name, schema: EntitlementSchema },
  { name: AiSettingsRow.name, schema: AiSettingsSchema },
  { name: AiSettingsLogRow.name, schema: AiSettingsLogSchema },
  { name: AiUsageRow.name, schema: AiUsageSchema },
  { name: AiDayCountRow.name, schema: AiDayCountSchema },
  { name: AiDailyRow.name, schema: AiDailySchema },
  { name: AiQualityRow.name, schema: AiQualitySchema },
];
