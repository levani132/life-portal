import { Inject, Injectable, Logger } from '@nestjs/common';
import type { TrybeCreatorOption, TrybeFigures, TrybeUnavailable } from '@life-portal/shared-types';
import { CONFIG, type AppConfig } from '../config/configuration';
import { trybeCreatorHandles } from './creator-link-rules';

/**
 * LP-279 (spec 063): Trybe's read-only Brand API, for the creators' commission figures in
 * Menu → Creators. The key (`TRYBE_BRAND_API_KEY`) is added to each request here and never
 * stored, logged or returned; answers are kept a few minutes so a page load or two does not spend
 * Trybe's rate limit. Every failure is an answer (`{ ok: false, reason }`), never a throw.
 */
export const TRYBE_BRAND_API = 'https://api.jointrybe.com/v1';

export type TrybeFailure = { ok: false; reason: TrybeUnavailable };
export type TrybeAnswer<T> = { ok: true; body: T } | TrybeFailure;
/** Narrows an answer (the API's tsconfig does not narrow on `ok` alone). */
export const trybeFailed = (answer: TrybeAnswer<unknown>): answer is TrybeFailure => !answer.ok;

/** Trybe's documented errors: 401 invalid_api_key, 403 feature_not_enabled, 404, 429, 503. */
export function trybeErrorReason(status: number | undefined): TrybeUnavailable {
  if (status === 401) return 'invalid_key';
  if (status === 403) return 'not_enabled';
  if (status === 404) return 'not_found';
  if (status === 429) return 'rate_limited';
  return 'error';
}

/** How long an answer is kept: a good one five minutes, a refusal a minute, a failure half that. */
export function trybeCacheMs(answer: TrybeAnswer<unknown>): number {
  if (!trybeFailed(answer)) return 5 * 60_000;
  return answer.reason === 'error' ? 30_000 : 60_000;
}

const day = (date: Date) => date.toISOString().slice(0, 10);
const addDays = (value: string, days: number) => {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return day(date);
};

/**
 * The two ranges shown, in whole UTC days ending yesterday (Trybe rejects a future end): the last
 * 30 days, and since the creator joined, at most 365 days (Trybe rejects longer). No "since" range
 * when they joined today. Pure: "today" is explicit.
 */
export function trybeRanges(today: string, joinedAt?: string): { last30: { start: string; end: string }; sinceJoined?: { start: string; end: string } } {
  const end = addDays(today, -1);
  const last30 = { start: addDays(today, -30), end };
  if (!joinedAt) return { last30 };
  const joined = joinedAt.slice(0, 10);
  const earliest = addDays(end, -364);
  const start = joined > earliest ? joined : earliest;
  return start > end ? { last30 } : { last30, sinceJoined: { start, end } };
}

const whole = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : 0);
const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined);

/**
 * One `creator_performance` row as we show it: Trybe's own earnings, conversions and GMV and the
 * creator's submissions. The ad-platform numbers (spend, purchases, purchase value, ROAS) are left
 * out on purpose: they are not Trybe's and are never added to its GMV.
 */
export function trybeFigures(row: unknown): TrybeFigures | undefined {
  if (!row || typeof row !== 'object') return undefined;
  const value = row as { performance?: Record<string, unknown>; activity?: Record<string, unknown> };
  const performance = value.performance;
  if (!performance) return undefined;
  const last = text(value.activity?.['last_submission_at']);
  return {
    startDate: text(performance['start_date']) ?? '',
    endDate: text(performance['end_date']) ?? '',
    earningsCents: whole(performance['earnings_cents']),
    trybeConversions: whole(performance['trybe_conversions']),
    trybeGmvCents: whole(performance['trybe_gmv_cents']),
    newSubmissions: whole(performance['new_submissions']),
    ...(last ? { lastSubmissionAt: last } : {}),
  };
}

/** A `creator` object (or a performance row's `creator`) as an option to link. */
export function trybeCreatorOption(value: unknown): (TrybeCreatorOption & { joinedAt?: string; handles?: string[] }) | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const creator = value as Record<string, unknown>;
  const id = text(creator['id']);
  if (!id) return undefined;
  const avatarUrl = text(creator['avatar_url']);
  const joinedAt = text(creator['joined_at']);
  // LP-344: handles, only when Trybe sends them, for matching a creator who links themselves; never returned.
  const handles = trybeCreatorHandles(creator);
  return {
    id,
    name: text(creator['name']) ?? id,
    ...(avatarUrl && /^https:\/\//.test(avatarUrl) ? { avatarUrl } : {}),
    ...(joinedAt ? { joinedAt } : {}),
    ...(handles.length ? { handles } : {}),
  };
}

/** LP-331: the creator behind one link code, from a submission. */
export interface TrybeCodeCreator {
  id: string;
  name: string;
  /** LP-344: handles, when the submission's creator object carries any. */
  handles?: string[];
}

/**
 * LP-331: one submission (an approved video) as its link code and its creator. Trybe documents
 * `trybe_id` (the code in `?trybe=`) and a `creator` object (`id`, `name`); anything without both
 * is skipped.
 */
export function trybeSubmission(value: unknown): { code: string; creator: TrybeCodeCreator } | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const item = value as Record<string, unknown>;
  const code = text(item['trybe_id']);
  const creator = trybeCreatorOption(item['creator']);
  if (!code || !creator) return undefined;
  return { code, creator: { id: creator.id, name: creator.name, ...(creator.handles ? { handles: creator.handles } : {}) } };
}

/**
 * LP-332: what we show of one submission besides its code and creator. Trybe's docs name only
 * `trybe_id` and `creator` for certain, so everything else is read only when it is there, under the
 * names below, and shown as "not available" otherwise: a link to the video (`https://` only), its
 * views, a title, the platform, when it was submitted and its status.
 */
export interface TrybeSubmissionInfo {
  /** Trybe's own id (`sub_…`), for Get a submission. */
  id?: string;
  code: string;
  creator: TrybeCodeCreator;
  videoUrl?: string;
  views?: number;
  title?: string;
  platform?: string;
  submittedAt?: string;
  status?: string;
}

const firstText = (item: Record<string, unknown>, paths: string[]) => {
  for (const path of paths) {
    const value = path.split('.').reduce<unknown>((at, key) => (at && typeof at === 'object' ? (at as Record<string, unknown>)[key] : undefined), item);
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return undefined;
};
const firstCount = (item: Record<string, unknown>, paths: string[]) => {
  for (const path of paths) {
    const value = path.split('.').reduce<unknown>((at, key) => (at && typeof at === 'object' ? (at as Record<string, unknown>)[key] : undefined), item);
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return Math.round(value);
  }
  return undefined;
};

/** Where a submission's video link and views may be, by the names Trybe and similar APIs use. */
export const SUBMISSION_URL_FIELDS = ['post_url', 'video_url', 'content_url', 'url', 'permalink', 'media_url', 'video.url', 'post.url', 'content.url'];
export const SUBMISSION_VIEW_FIELDS = ['views', 'view_count', 'views_count', 'performance.views', 'metrics.views', 'stats.views', 'post.views', 'video.views'];

/** LP-332: a submission as we show it, or undefined without a code and a creator. */
export function trybeSubmissionInfo(value: unknown): TrybeSubmissionInfo | undefined {
  const base = trybeSubmission(value);
  if (!base) return undefined;
  const item = value as Record<string, unknown>;
  const id = firstText(item, ['id']);
  const url = firstText(item, SUBMISSION_URL_FIELDS);
  const views = firstCount(item, SUBMISSION_VIEW_FIELDS);
  const title = firstText(item, ['title', 'caption', 'name', 'description']);
  const platform = firstText(item, ['platform', 'network', 'social_platform']);
  const submittedAt = firstText(item, ['submitted_at', 'created_at']);
  const status = firstText(item, ['status']);
  return {
    ...base,
    ...(id ? { id } : {}),
    ...(url && /^https:\/\/[^\s]+$/.test(url) && url.length <= 500 ? { videoUrl: url } : {}),
    ...(views !== undefined ? { views } : {}),
    ...(title ? { title: title.slice(0, 140) } : {}),
    ...(platform ? { platform: platform.slice(0, 40) } : {}),
    ...(submittedAt && Number.isFinite(Date.parse(submittedAt)) ? { submittedAt } : {}),
    ...(status ? { status: status.slice(0, 40) } : {}),
  };
}

/**
 * LP-345: a submission Trybe has not given a link code yet (no `trybe_id`), by its own id: its
 * creator is known, so a creator pasting its share link (`jointrybe.com/s/<id>`) can still link,
 * and their page says the video has no code yet.
 */
export interface TrybeUncodedSubmission {
  id: string;
  creator: TrybeCodeCreator;
  videoUrl?: string;
  title?: string;
  platform?: string;
  submittedAt?: string;
}

/** LP-345: a submission with an id and a creator but no `trybe_id`, or undefined. */
export function trybeUncodedSubmission(value: unknown): TrybeUncodedSubmission | undefined {
  if (!value || typeof value !== 'object' || trybeSubmission(value)) return undefined;
  const item = value as Record<string, unknown>;
  const id = firstText(item, ['id']);
  const creator = trybeCreatorOption(item['creator']);
  if (!id || !creator) return undefined;
  const info = trybeSubmissionInfo({ ...item, trybe_id: 'placeholder' });
  return {
    id,
    creator: { id: creator.id, name: creator.name, ...(creator.handles ? { handles: creator.handles } : {}) },
    ...(info?.videoUrl ? { videoUrl: info.videoUrl } : {}),
    ...(info?.title ? { title: info.title } : {}),
    ...(info?.platform ? { platform: info.platform } : {}),
    ...(info?.submittedAt ? { submittedAt: info.submittedAt } : {}),
  };
}

/** LP-345: a submission by its own id, as self-linking needs it: its code when it has one, and its creator. */
export interface TrybeSubmissionRef {
  code?: string;
  creator: TrybeCodeCreator;
}

/**
 * LP-331: Trybe's "List submissions". The path and its paging are written from Trybe's docs
 * ("Endpoints: List submissions") to match `/creators` (`limit`, `after`, `has_more`,
 * `next_cursor`); check them against that page if codes stop matching.
 */
export const TRYBE_SUBMISSIONS_PATH = '/submissions';
/** At most this many pages of 100 are read (2,000 submissions). */
export const TRYBE_SUBMISSION_PAGES = 20;

export interface TrybeList {
  data?: unknown[];
  has_more?: boolean;
  next_cursor?: string | null;
}

@Injectable()
export class TrybeBrandClient {
  private readonly logger = new Logger('TrybeBrand');
  private readonly cache = new Map<string, { at: number; answer: TrybeAnswer<unknown> }>();
  /** Seams for the unit test. */
  fetcher: typeof fetch = (input, init) => fetch(input, init);
  now: () => number = () => Date.now();

  constructor(@Inject(CONFIG) private readonly config: AppConfig) {}

  get configured(): boolean {
    return !!this.config.trybeBrandApiKey;
  }

  async get<T>(path: string, query: Record<string, string | undefined> = {}): Promise<TrybeAnswer<T>> {
    const key = this.config.trybeBrandApiKey;
    if (!key) return { ok: false, reason: 'key_missing' };
    const url = new URL(`${TRYBE_BRAND_API}${path}`);
    for (const [name, value] of Object.entries(query)) if (value !== undefined) url.searchParams.set(name, value);
    const cacheKey = url.toString();
    const cached = this.cache.get(cacheKey);
    if (cached && this.now() - cached.at < trybeCacheMs(cached.answer)) return cached.answer as TrybeAnswer<T>;
    let answer: TrybeAnswer<T>;
    try {
      const response = await this.fetcher(url, { headers: { authorization: `Bearer ${key}`, accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
      if (response.ok) answer = { ok: true, body: (await response.json()) as T };
      else {
        answer = { ok: false, reason: trybeErrorReason(response.status) };
        // The path and the status only: never the key, the query or Trybe's body.
        this.logger.warn(`Trybe Brand API ${path} answered ${response.status}`);
      }
    } catch {
      answer = { ok: false, reason: 'error' };
      this.logger.warn(`Trybe Brand API ${path} did not answer`);
    }
    if (this.cache.size > 500) this.cache.clear();
    this.cache.set(cacheKey, { at: this.now(), answer });
    return answer;
  }

  /** Every active creator (enrolled, not departed), up to 500. */
  async creators(): Promise<TrybeAnswer<(TrybeCreatorOption & { joinedAt?: string })[]>> {
    const creators: (TrybeCreatorOption & { joinedAt?: string })[] = [];
    let after: string | undefined;
    for (let page = 0; page < 5; page++) {
      const answer = await this.get<TrybeList>('/creators', { limit: '100', after });
      if (trybeFailed(answer)) return page === 0 ? answer : { ok: true, body: creators };
      for (const item of (answer as { body: TrybeList }).body.data ?? []) {
        const option = trybeCreatorOption(item);
        if (option) creators.push(option);
      }
      const list = (answer as { body: TrybeList }).body;
      if (!list.has_more || !list.next_cursor) break;
      after = list.next_cursor;
    }
    return { ok: true, body: creators.sort((a, b) => a.name.localeCompare(b.name)) };
  }

  /**
   * LP-332: every submission we can read, from every page of List submissions (at most 20 pages of
   * 100). A page that fails after the first leaves the list `partial`.
   */
  async submissions(): Promise<TrybeAnswer<{ items: TrybeSubmissionInfo[]; partial: boolean; uncoded?: TrybeUncodedSubmission[] }>> {
    const items: TrybeSubmissionInfo[] = [];
    const uncoded: TrybeUncodedSubmission[] = [];
    let after: string | undefined;
    let partial = false;
    for (let page = 0; page < TRYBE_SUBMISSION_PAGES; page++) {
      const answer = await this.get<TrybeList>(TRYBE_SUBMISSIONS_PATH, { limit: '100', after });
      if (trybeFailed(answer)) {
        if (page === 0) return answer;
        partial = true;
        break;
      }
      const list = (answer as { body: TrybeList }).body;
      for (const item of list.data ?? []) {
        const submission = trybeSubmissionInfo(item);
        if (submission) items.push(submission);
        else {
          const waiting = trybeUncodedSubmission(item);
          if (waiting) uncoded.push(waiting);
        }
      }
      if (!list.has_more || !list.next_cursor) break;
      if (page === TRYBE_SUBMISSION_PAGES - 1) partial = true;
      after = list.next_cursor;
    }
    return { ok: true, body: { items, partial, uncoded } };
  }

  /**
   * LP-332: one submission by Trybe's id (Get a submission), for views or a link the list did not
   * carry. Assumed at `/submissions/{id}`, answering the submission itself or `{ data }`.
   */
  async submission(id: string): Promise<TrybeAnswer<TrybeSubmissionInfo>> {
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) return { ok: false, reason: 'not_found' };
    const answer = await this.get<Record<string, unknown>>(`${TRYBE_SUBMISSIONS_PATH}/${id}`);
    if (trybeFailed(answer)) return answer;
    const body = (answer as { body: Record<string, unknown> }).body;
    const info = trybeSubmissionInfo(body?.['data'] && typeof body['data'] === 'object' ? body['data'] : body);
    return info ? { ok: true, body: info } : { ok: false, reason: 'not_found' };
  }

  /**
   * LP-331: every link code we know of and its creator, from every page of List submissions.
   * There is no lookup from a code alone. A page that fails after the first leaves the map
   * `partial`: codes it would have held show as unknown, and nothing is paid for them.
   */
  async codeCreators(): Promise<TrybeAnswer<{ codes: Record<string, TrybeCodeCreator>; partial: boolean; submissions?: Record<string, TrybeSubmissionRef> }>> {
    const answer = await this.submissions();
    if (trybeFailed(answer)) return answer;
    const { items, partial, uncoded } = (answer as { body: { items: TrybeSubmissionInfo[]; partial: boolean; uncoded?: TrybeUncodedSubmission[] } }).body;
    const codes: Record<string, TrybeCodeCreator> = {};
    // LP-345: also by the submission's own id (the `jointrybe.com/s/<id>` share link), coded or not.
    const submissions: Record<string, TrybeSubmissionRef> = {};
    for (const item of items) {
      codes[item.code] = item.creator;
      if (item.id) submissions[item.id] = { code: item.code, creator: item.creator };
    }
    for (const item of uncoded ?? []) submissions[item.id] = { creator: item.creator };
    return { ok: true, body: { codes, partial, submissions } };
  }

  /** One creator's row for a range: the row, or `not_found` when Trybe does not list them. */
  async performance(creatorId: string, start: string, end: string): Promise<TrybeAnswer<{ creator?: TrybeCreatorOption & { joinedAt?: string }; figures: TrybeFigures }>> {
    const answer = await this.get<TrybeList>('/creator-performance', { creator_id: creatorId, start_date: start, end_date: end, limit: '1' });
    if (trybeFailed(answer)) return answer;
    const row = ((answer as { body: TrybeList }).body.data ?? []).find((item) => trybeCreatorOption((item as { creator?: unknown })?.creator)?.id === creatorId);
    const figures = trybeFigures(row);
    if (!row || !figures) return { ok: false, reason: 'not_found' };
    const option = trybeCreatorOption((row as { creator?: unknown }).creator);
    const creator = option ? { id: option.id, name: option.name, ...(option.avatarUrl ? { avatarUrl: option.avatarUrl } : {}), ...(option.joinedAt ? { joinedAt: option.joinedAt } : {}) } : undefined;
    return { ok: true, body: { ...(creator ? { creator } : {}), figures } };
  }
}
