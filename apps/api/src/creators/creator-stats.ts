import { Controller, Get, Header, Injectable, NotFoundException, Param, ServiceUnavailableException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import type { CreatorVideoMedia, CreatorFunnel, CreatorStatsDetail, CreatorStatsList, CreatorStatsRow, CreatorSubmissionStats, CreatorTrybeCredit, MyCreatorStats, TrybeCreatorOption, TrybeUnavailable } from '@life-portal/shared-types';
import { AccessService } from '../access/access.module';
import { AiCoreService } from '../ai/ai-core';
import { AsPerson } from '../auth/acting';
import { CurrentUser } from '../auth/current-user.decorator';
import { BillingService } from '../billing/billing';
import { TrybeService } from '../billing/trybe';
import { cleanTrybeCode } from '../billing/trybe-rules';
import { Today } from '../common/today';
import { SiteCountsService } from '../usage/usage.module';
import { CreatorBonusesService } from './creator-bonuses';
import { emptyFunnel, funnelsByCode, myCreatorStats, ownSubmissions, sumFunnels } from './creator-stats-rules';
import { CreatorBioService, type BioRow } from './creator-bio';
import { TrybeBrandClient, trybeFailed, trybeRanges, type TrybeSubmissionInfo, type TrybeUncodedSubmission } from './trybe-brand';

/** Submissions looked up one by one (Get a submission) on a creator's page, at most. */
const SUBMISSION_LOOKUPS = 30;

type Facts = {
  funnels: Record<string, CreatorFunnel>;
  /** LP-355: per code, what came through a bio link (`via=bio`): its visits and the sign-ups whose click had it. */
  bioFunnels: Record<string, CreatorFunnel>;
  submissions: TrybeSubmissionInfo[];
  /** LP-345: submissions without a code yet. */
  uncoded: TrybeUncodedSubmission[];
  creators: Map<string, TrybeCreatorOption & { joinedAt?: string }>;
  codesUnavailable?: TrybeUnavailable;
  codesPartial?: boolean;
};

/** LP-355: a creator's bio-link funnel over their codes, when anything came through it. */
function bioOf(codes: string[], facts: Facts): { bio?: CreatorFunnel } {
  const bio = sumFunnels(codes.map((code) => facts.bioFunnels[code] ?? emptyFunnel()));
  return bio.visits || bio.signups ? { bio } : {};
}

/**
 * LP-332: Menu → Creators → Performance, developer only. How each creator, and each of their
 * videos (a Trybe submission, one `?trybe=` code), performs from link visit to money: link visits
 * (`trybe_link_visits`), sign-ups, trials, paying customers, revenue less refunds, and retention in
 * months 2 and 3, beside their bonuses and what Trybe credited them.
 *
 * Counts and totals only: accounts are read through the owning modules' exported reads
 * (`TrybeService.codeAccounts`, `AiCoreService.trialStartedAmong`, `BillingService.yearlyAmong`),
 * turned into numbers by `funnelsByCode`, and never returned, listed or counted per person.
 */
@Injectable()
export class CreatorStatsService {
  constructor(
    private readonly access: AccessService,
    private readonly orders: TrybeService,
    private readonly billing: BillingService,
    private readonly ai: AiCoreService,
    private readonly counts: SiteCountsService,
    private readonly bonuses: CreatorBonusesService,
    private readonly trybe: TrybeBrandClient,
    /** `CreatorApplicationRow` (creators.module.ts), named so this file does not import that one back. */
    @InjectModel('CreatorApplicationRow') private readonly applications: Model<BioRow>,
    private readonly bio: CreatorBioService,
  ) {}

  private async facts(now: Date): Promise<Facts> {
    const [accounts, visits, bioVisits, submissions, listed] = await Promise.all([
      this.orders.codeAccounts(),
      this.counts.linkVisits(),
      this.counts.linkVisits(undefined, { bio: true }),
      this.trybe.submissions(),
      this.trybe.creators(),
    ]);
    const ids = accounts.map((account) => account.userId);
    const [trials, yearly] = await Promise.all([this.ai.trialStartedAmong(ids), this.billing.yearlyAmong(ids)]);
    const funnelAccounts = accounts.map((account) => ({ code: account.code, bio: !!account.bio, trial: trials.has(account.userId), yearly: yearly.has(account.userId), payments: account.payments }));
    const funnels = funnelsByCode(funnelAccounts, visits, now);
    const bioFunnels = funnelsByCode(
      funnelAccounts.filter((account) => account.bio),
      Object.fromEntries(Object.entries(bioVisits).filter(([, count]) => count > 0)),
      now,
    );
    const creators = new Map<string, TrybeCreatorOption & { joinedAt?: string }>();
    if (!trybeFailed(listed)) for (const creator of (listed as { body: (TrybeCreatorOption & { joinedAt?: string })[] }).body) creators.set(creator.id, creator);
    if (trybeFailed(submissions)) return { funnels, bioFunnels, submissions: [], uncoded: [], creators, codesUnavailable: submissions.reason };
    const body = (submissions as { body: { items: TrybeSubmissionInfo[]; partial: boolean; uncoded?: TrybeUncodedSubmission[] } }).body;
    for (const item of body.items) if (!creators.has(item.creator.id)) creators.set(item.creator.id, { id: item.creator.id, name: item.creator.name });
    return { funnels, bioFunnels, submissions: body.items, uncoded: body.uncoded ?? [], creators, ...(body.partial ? { codesPartial: true } : {}) };
  }

  /** Trybe's credit since the creator joined (at most 365 days), or the last 30 days without a join date. */
  private async credit(creator: { id: string; joinedAt?: string }, today: string): Promise<CreatorTrybeCredit> {
    const ranges = trybeRanges(today, creator.joinedAt);
    const range = ranges.sinceJoined ?? ranges.last30;
    const answer = await this.trybe.performance(creator.id, range.start, range.end);
    if (trybeFailed(answer)) return { ...range, unavailable: answer.reason };
    const figures = (answer as { body: { figures: { earningsCents: number; trybeConversions: number; trybeGmvCents: number } } }).body.figures;
    return { ...range, earningsCents: figures.earningsCents, trybeConversions: figures.trybeConversions, trybeGmvCents: figures.trybeGmvCents };
  }

  async list(developerId: string, today: string, now = new Date()): Promise<CreatorStatsList> {
    this.access.requireDeveloper(developerId);
    const [facts, totals] = await Promise.all([this.facts(now), this.bonuses.totals(now)]);
    const codesOf = new Map<string, string[]>();
    for (const item of facts.submissions) codesOf.set(item.creator.id, [...(codesOf.get(item.creator.id) ?? []), item.code]);
    const named = new Set(facts.submissions.map((item) => item.code));
    const creators: CreatorStatsRow[] = await Promise.all(
      [...facts.creators.values()].map(async (creator) => {
        const codes = [...new Set(codesOf.get(creator.id) ?? [])];
        return {
          creatorId: creator.id,
          name: creator.name,
          ...(creator.avatarUrl ? { avatarUrl: creator.avatarUrl } : {}),
          submissions: codes.length,
          funnel: sumFunnels(codes.map((code) => facts.funnels[code] ?? emptyFunnel())),
          ...bioOf(codes, facts),
          bonus: totals[creator.id] ?? { owed: [], waiting: [], sent: [] },
          trybe: await this.credit(creator, today),
        };
      }),
    );
    const unknownCodes = Object.keys(facts.funnels).filter((code) => !named.has(code));
    return {
      creators: creators.sort((a, b) => a.name.localeCompare(b.name) || a.creatorId.localeCompare(b.creatorId)),
      ...(unknownCodes.length ? { unknown: { codes: unknownCodes.length, funnel: sumFunnels(unknownCodes.map((code) => facts.funnels[code])) } } : {}),
      ...(facts.codesUnavailable ? { codesUnavailable: facts.codesUnavailable } : {}),
      ...(facts.codesPartial ? { codesPartial: true } : {}),
    };
  }

  async detail(developerId: string, creatorId: string, today: string, now = new Date()): Promise<CreatorStatsDetail> {
    this.access.requireDeveloper(developerId);
    // LP-355: the bio link's name of the creator linked to it, as it stands (never assigned here).
    const linked = await this.applications.findOne({ trybeCreatorId: creatorId, status: 'approved' }).select('bioName').lean();
    const found = await this.creatorView(creatorId, today, now, false, linked?.bioName);
    if (!found) throw new NotFoundException({ code: 'NO_CREATOR', message: 'Trybe does not list that creator.' });
    return found.detail;
  }

  /**
   * LP-343: the signed-in creator's own numbers: the developer's view of their Trybe creator
   * (`creatorView`, the same code path), narrowed by `myCreatorStats`. Only an approved creator;
   * `linked: false` until the developer links them to Trybe.
   */
  async mine(userId: string, today: string, now = new Date()): Promise<MyCreatorStats> {
    const application = await this.applications.findOne({ userId, status: 'approved' }).lean();
    if (!application) throw new NotFoundException({ code: 'NOT_A_CREATOR', message: 'This is for approved creators.' });
    if (!application.trybeCreatorId) return { linked: false };
    // LP-355: their bio link's name, given its default the first time.
    const bioName = await this.bio.nameOf(application, now);
    const [found, rateBp] = await Promise.all([this.creatorView(application.trybeCreatorId, today, now, true, bioName), this.bonuses.rateBp()]);
    // `creatorView` always answers with a fallback; the check keeps the types honest.
    if (!found) return { linked: false };
    return myCreatorStats(found.detail, rateBp, found.codesUnavailable, application.bioNameChangedAt ? { canChange: false } : { canChange: true });
  }

  /**
   * LP-354: a fresh link to play one of a creator's videos: the submission with that code that
   * Trybe lists under that creator (`ownSubmissions`, as their page does), read again from Trybe
   * every time and never kept. Another creator's code is 404, like a code nobody has.
   */
  private async media(creatorId: string, code: string): Promise<CreatorVideoMedia> {
    const clean = cleanTrybeCode(code);
    if (!clean) throw new NotFoundException({ code: 'NO_VIDEO', message: 'That video is not one of yours.' });
    const listed = await this.trybe.submissions();
    if (trybeFailed(listed)) throw new ServiceUnavailableException({ code: 'TRYBE_UNAVAILABLE', message: 'Couldn’t reach Trybe, try again later.' });
    const item = ownSubmissions((listed as { body: { items: TrybeSubmissionInfo[] } }).body.items, creatorId).get(clean);
    if (!item?.id) throw new NotFoundException({ code: 'NO_VIDEO', message: 'That video is not one of yours.' });
    const media = await this.trybe.submissionMedia(item.id);
    if (trybeFailed(media)) {
      if (media.reason === 'not_found') throw new NotFoundException({ code: 'NO_MEDIA', message: 'This video can’t play here. Watch it in Trybe.' });
      throw new ServiceUnavailableException({ code: 'TRYBE_UNAVAILABLE', message: 'Couldn’t reach Trybe, try again later.' });
    }
    return (media as { body: CreatorVideoMedia }).body;
  }

  /** LP-354: the signed-in approved, linked creator's own video only. */
  async myMedia(userId: string, code: string): Promise<CreatorVideoMedia> {
    const application = await this.applications.findOne({ userId, status: 'approved' }).select('trybeCreatorId').lean();
    if (!application?.trybeCreatorId) throw new NotFoundException({ code: 'NOT_A_CREATOR', message: 'This is for approved creators.' });
    return this.media(application.trybeCreatorId, code);
  }

  /** LP-354: the developer, from a creator's Performance page. */
  async adminMedia(developerId: string, creatorId: string, code: string): Promise<CreatorVideoMedia> {
    this.access.requireDeveloper(developerId);
    return this.media(creatorId, code);
  }

  /**
   * One creator's videos, funnel, bonuses and Trybe credit. Undefined when Trybe does not name the
   * creator, unless `fallback`: then their own page still shows what is known (bonuses, visits of
   * no video yet), for a linked creator Trybe no longer lists or could not be read.
   */
  private async creatorView(creatorId: string, today: string, now: Date, fallback = false, bioName?: string): Promise<{ detail: CreatorStatsDetail; codesUnavailable?: TrybeUnavailable } | undefined> {
    const facts = await this.facts(now);
    const creator = facts.creators.get(creatorId) ?? (fallback ? { id: creatorId, name: '' } : undefined);
    if (!creator) return undefined;
    const mine = ownSubmissions(facts.submissions, creatorId);
    // Views or a link the list did not carry: ask for the submission itself, a few at most.
    let lookups = 0;
    for (const [code, item] of mine) {
      // LP-352: the transcript's first line comes only from the submission itself.
      if ((item.views !== undefined && item.videoUrl && item.firstLine) || !item.id || lookups >= SUBMISSION_LOOKUPS) continue;
      lookups += 1;
      const answer = await this.trybe.submission(item.id);
      if (trybeFailed(answer)) continue;
      const more = (answer as { body: TrybeSubmissionInfo }).body;
      mine.set(code, { ...more, ...item, ...(item.views === undefined && more.views !== undefined ? { views: more.views } : {}), ...(!item.videoUrl && more.videoUrl ? { videoUrl: more.videoUrl } : {}), ...(!item.thumbnailUrl && more.thumbnailUrl ? { thumbnailUrl: more.thumbnailUrl } : {}), ...(!item.firstLine && more.firstLine ? { firstLine: more.firstLine } : {}) });
    }
    const submissions: CreatorSubmissionStats[] = [...mine.values()]
      .map((item) => ({
        code: item.code,
        ...(item.videoUrl ? { videoUrl: item.videoUrl } : {}),
        ...(item.views !== undefined ? { views: item.views } : {}),
        ...(item.title ? { title: item.title } : {}),
        ...(item.platform ? { platform: item.platform } : {}),
        ...(item.submittedAt ? { submittedAt: item.submittedAt } : {}),
        ...(item.status ? { status: item.status } : {}),
        ...(item.thumbnailUrl ? { thumbnailUrl: item.thumbnailUrl } : {}),
        ...(item.firstLine ? { firstLine: item.firstLine } : {}),
        funnel: facts.funnels[item.code] ?? emptyFunnel(),
      }))
      .sort((a, b) => (b.submittedAt ?? '').localeCompare(a.submittedAt ?? '') || a.code.localeCompare(b.code));
    const uncoded = facts.uncoded
      .filter((item) => item.creator.id === creatorId)
      .map(({ id, videoUrl, title, platform, submittedAt, thumbnailUrl }) => ({
        id,
        ...(videoUrl ? { videoUrl } : {}),
        ...(title ? { title } : {}),
        ...(platform ? { platform } : {}),
        ...(submittedAt ? { submittedAt } : {}),
        ...(thumbnailUrl ? { thumbnailUrl } : {}),
      }))
      .sort((a, b) => (b.submittedAt ?? '').localeCompare(a.submittedAt ?? ''));
    const [totals, history, trybe] = await Promise.all([this.bonuses.totals(now), this.bonuses.historyOf(creatorId), this.credit(creator, today)]);
    return {
      detail: {
        creator: { id: creator.id, name: creator.name, ...(creator.avatarUrl ? { avatarUrl: creator.avatarUrl } : {}), ...(creator.joinedAt ? { joinedAt: creator.joinedAt } : {}) },
        funnel: sumFunnels(submissions.map((item) => item.funnel)),
        ...bioOf(
          submissions.map((item) => item.code),
          facts,
        ),
        ...(bioName ? { bioName } : {}),
        bonus: totals[creatorId] ?? { owed: [], waiting: [], sent: [] },
        trybe,
        history,
        submissions,
        ...(uncoded.length ? { uncoded } : {}),
        ...(facts.codesPartial ? { codesPartial: true } : {}),
      },
      ...(facts.codesUnavailable ? { codesUnavailable: facts.codesUnavailable } : {}),
    };
  }
}

/** LP-343: the signed-in creator's own page (Menu → Creator). Closed to pages: a page is not a creator. */
/** LP-354: a fresh link to play one of the signed-in creator's own videos. Never cached. */
@AsPerson()
@Controller('creators/me/videos')
export class MyCreatorVideosController {
  constructor(private readonly stats: CreatorStatsService) {}

  @Get(':code/media') @Header('Cache-Control', 'no-store') media(@CurrentUser('userId') userId: string, @Param('code') code: string) {
    return this.stats.myMedia(userId, code);
  }
}

@AsPerson()
@Controller('creators/me/stats')
export class MyCreatorStatsController {
  constructor(private readonly stats: CreatorStatsService) {}

  @Get() mine(@CurrentUser('userId') userId: string, @Today() today: string) {
    return this.stats.mine(userId, today);
  }
}

/** Developer only; closed to pages like the rest of Menu → Creators. */
@AsPerson()
@Controller('creators/admin/performance')
export class CreatorStatsController {
  constructor(private readonly stats: CreatorStatsService) {}

  @Get() list(@CurrentUser('userId') userId: string, @Today() today: string) {
    return this.stats.list(userId, today);
  }
  @Get(':creatorId/videos/:code/media') @Header('Cache-Control', 'no-store') media(@CurrentUser('userId') userId: string, @Param('creatorId') creatorId: string, @Param('code') code: string) {
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(creatorId)) throw new NotFoundException({ code: 'NO_VIDEO', message: 'That video is not one of theirs.' });
    return this.stats.adminMedia(userId, creatorId, code);
  }
  @Get(':creatorId') detail(@CurrentUser('userId') userId: string, @Param('creatorId') creatorId: string, @Today() today: string) {
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(creatorId)) throw new NotFoundException({ code: 'NO_CREATOR', message: 'Trybe does not list that creator.' });
    return this.stats.detail(userId, creatorId, today);
  }
}
