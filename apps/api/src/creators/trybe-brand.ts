import { Inject, Injectable, Logger } from '@nestjs/common';
import { TRYBE_MEDIA_HOST, TRYBE_MEDIA_PATH, type CreatorVideoMedia, type TrybeCreatorOption, type TrybeFigures, type TrybeUnavailable } from '@life-portal/shared-types';
import { CONFIG, type AppConfig } from '../config/configuration';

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
export function trybeCreatorOption(value: unknown): (TrybeCreatorOption & { joinedAt?: string; instagram?: string; tiktok?: string }) | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const creator = value as Record<string, unknown>;
  const id = text(creator['id']);
  if (!id) return undefined;
  const avatarUrl = text(creator['avatar_url']);
  const joinedAt = text(creator['joined_at']);
  // LP-349: Trybe's `instagram` and `tiktok` usernames (often null), for matching an applicant; never returned.
  const instagram = text(creator['instagram']);
  const tiktok = text(creator['tiktok']);
  return {
    id,
    name: text(creator['name']) ?? id,
    ...(avatarUrl && /^https:\/\//.test(avatarUrl) ? { avatarUrl } : {}),
    ...(joinedAt ? { joinedAt } : {}),
    ...(instagram && instagram.length <= 100 ? { instagram } : {}),
    ...(tiktok && tiktok.length <= 100 ? { tiktok } : {}),
  };
}

/** LP-331: the creator behind one link code, from a submission. */
export interface TrybeCodeCreator {
  id: string;
  name: string;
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
  return { code, creator: { id: creator.id, name: creator.name } };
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
  /** LP-352: Trybe's public poster frame, https on `cdn.jointrybe.com` only (`trybeThumbnailUrl`). */
  thumbnailUrl?: string;
  /** LP-352: the first sentence of the transcript (Get a submission), plain text, cut short. */
  firstLine?: string;
}

/** LP-352: the only host a thumbnail may come from (also in the web CSP's `img-src`). */
export const TRYBE_THUMBNAIL_HOST = 'cdn.jointrybe.com';

/** LP-352: a thumbnail address as kept: https, on Trybe's CDN, no credentials or port, or undefined. */
export function trybeThumbnailUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 500) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.hostname !== TRYBE_THUMBNAIL_HOST || url.port || url.username || url.password) return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
}

/**
 * LP-354: a submission's media link as we pass it on: https on exactly Trybe's storage host, under
 * its bucket's folder for our brand (`TRYBE_MEDIA_PATH`), no port or credentials; else undefined.
 * Read from `asset.url` (as Trybe sends it) or `media_url`; `expires_at` when it parses.
 */
export function trybeMediaLink(item: unknown): CreatorVideoMedia | undefined {
  if (!item || typeof item !== 'object') return undefined;
  const value = item as Record<string, unknown>;
  const asset = value['asset'] && typeof value['asset'] === 'object' ? (value['asset'] as Record<string, unknown>) : {};
  const raw = typeof asset['url'] === 'string' ? asset['url'] : typeof value['media_url'] === 'string' ? value['media_url'] : undefined;
  if (!raw || raw.length > 4000) return undefined;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return undefined;
  }
  if (url.protocol !== 'https:' || url.hostname !== TRYBE_MEDIA_HOST || url.port || url.username || url.password) return undefined;
  // The decoded path must stay inside the folder: no `..` climbing out of it.
  if (!url.pathname.startsWith(TRYBE_MEDIA_PATH) || /(^|\/)\.\.?(\/|$)/.test(decodeURIComponentSafe(url.pathname))) return undefined;
  const expires = asset['expires_at'] ?? value['expires_at'];
  const expiresAt = typeof expires === 'string' && Number.isFinite(Date.parse(expires)) ? new Date(expires).toISOString() : undefined;
  return { url: url.toString(), ...(expiresAt ? { expiresAt } : {}) };
}

function decodeURIComponentSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return '..';
  }
}

/** LP-352: a first line is at most this long. */
export const FIRST_LINE_MAX = 120;

/**
 * LP-352: the first spoken sentence of a submission's transcript, or undefined. Trybe answers
 * `transcript: { language, text }`; read defensively also a plain string, and segments (`[{ text }]`
 * under `transcript`, `transcript.segments` or `segments`). Plain text: control characters and
 * extra spaces go; cut at a word to `FIRST_LINE_MAX` with an ellipsis. Never the media link.
 */
export function transcriptFirstLine(item: unknown): string | undefined {
  if (!item || typeof item !== 'object') return undefined;
  const value = item as Record<string, unknown>;
  const segmentsText = (list: unknown) =>
    Array.isArray(list)
      ? list
          .slice(0, 50)
          .map((segment) => (typeof segment === 'string' ? segment : segment && typeof segment === 'object' ? (segment as Record<string, unknown>)['text'] : undefined))
          .filter((part): part is string => typeof part === 'string')
          .join(' ')
      : undefined;
  const transcript = value['transcript'];
  const raw =
    typeof transcript === 'string'
      ? transcript
      : transcript && typeof transcript === 'object' && !Array.isArray(transcript)
        ? typeof (transcript as Record<string, unknown>)['text'] === 'string'
          ? ((transcript as Record<string, unknown>)['text'] as string)
          : segmentsText((transcript as Record<string, unknown>)['segments'])
        : (segmentsText(transcript) ?? segmentsText(value['segments']));
  // eslint-disable-next-line no-control-regex
  const text = (raw ?? '').slice(0, 5000).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return undefined;
  const sentence = /^.*?[.!?…](?=\s|$)/.exec(text)?.[0] ?? text;
  if (sentence.length <= FIRST_LINE_MAX) return sentence;
  const cut = sentence.slice(0, FIRST_LINE_MAX - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > FIRST_LINE_MAX / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:–-]+$/, '')}…`;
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
  const thumbnailUrl = trybeThumbnailUrl(item['thumbnail_url']);
  const firstLine = transcriptFirstLine(item);
  return {
    ...base,
    ...(id ? { id } : {}),
    ...(url && /^https:\/\/[^\s]+$/.test(url) && url.length <= 500 ? { videoUrl: url } : {}),
    ...(views !== undefined ? { views } : {}),
    ...(title ? { title: title.slice(0, 140) } : {}),
    ...(platform ? { platform: platform.slice(0, 40) } : {}),
    ...(submittedAt && Number.isFinite(Date.parse(submittedAt)) ? { submittedAt } : {}),
    ...(status ? { status: status.slice(0, 40) } : {}),
    ...(thumbnailUrl ? { thumbnailUrl } : {}),
    ...(firstLine ? { firstLine } : {}),
  };
}

/**
 * LP-345: a submission without a link code (no `trybe_id`), by its own id: the creator's page says
 * the video has no code yet. Trybe gives every submission one (the last 8 hex characters of its
 * `submission_<uuid>` id, LP-349), so this is a guard more than a case.
 */
export interface TrybeUncodedSubmission {
  id: string;
  creator: TrybeCodeCreator;
  thumbnailUrl?: string;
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
    creator: { id: creator.id, name: creator.name },
    ...(info?.videoUrl ? { videoUrl: info.videoUrl } : {}),
    ...(info?.title ? { title: info.title } : {}),
    ...(info?.platform ? { platform: info.platform } : {}),
    ...(info?.submittedAt ? { submittedAt: info.submittedAt } : {}),
    ...(info?.thumbnailUrl ? { thumbnailUrl: info.thumbnailUrl } : {}),
  };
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
  /** LP-354: Get a submission, as read (never the raw body with its signed media link). */
  private readonly infoCache = new Map<string, { at: number; answer: TrybeAnswer<TrybeSubmissionInfo> }>();
  /** Seams for the unit test. */
  fetcher: typeof fetch = (input, init) => fetch(input, init);
  now: () => number = () => Date.now();

  constructor(@Inject(CONFIG) private readonly config: AppConfig) {}

  get configured(): boolean {
    return !!this.config.trybeBrandApiKey;
  }

  /**
   * `fresh` (LP-354): asked of Trybe every time and never kept, for a short-lived signed link.
   */
  async get<T>(path: string, query: Record<string, string | undefined> = {}, options: { fresh?: boolean } = {}): Promise<TrybeAnswer<T>> {
    const key = this.config.trybeBrandApiKey;
    if (!key) return { ok: false, reason: 'key_missing' };
    const url = new URL(`${TRYBE_BRAND_API}${path}`);
    for (const [name, value] of Object.entries(query)) if (value !== undefined) url.searchParams.set(name, value);
    const cacheKey = url.toString();
    const cached = options.fresh ? undefined : this.cache.get(cacheKey);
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
    if (options.fresh) return answer;
    if (this.cache.size > 500) this.cache.clear();
    this.cache.set(cacheKey, { at: this.now(), answer });
    return answer;
  }

  /**
   * Every active creator (enrolled, not departed), up to 500. A page that fails after the first,
   * or more than 500 creators, gives the pages read so far; with `complete` (LP-351: the automatic
   * link, whose "exactly one match" needs the whole list) it fails instead.
   */
  async creators(options: { complete?: boolean } = {}): Promise<TrybeAnswer<(TrybeCreatorOption & { joinedAt?: string })[]>> {
    const creators: (TrybeCreatorOption & { joinedAt?: string })[] = [];
    let after: string | undefined;
    let whole = false;
    for (let page = 0; page < 5; page++) {
      const answer = await this.get<TrybeList>('/creators', { limit: '100', after });
      if (trybeFailed(answer)) {
        if (page === 0 || options.complete) return answer;
        break;
      }
      for (const item of (answer as { body: TrybeList }).body.data ?? []) {
        const option = trybeCreatorOption(item);
        if (option) creators.push(option);
      }
      const list = (answer as { body: TrybeList }).body;
      if (!list.has_more || !list.next_cursor) {
        whole = true;
        break;
      }
      after = list.next_cursor;
    }
    if (options.complete && !whole) return { ok: false, reason: 'error' };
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
    // LP-354: Trybe's answer carries a signed media link, so the raw body is never kept: only what
    // `trybeSubmissionInfo` reads from it, for the same time a cached answer would be.
    const kept = this.infoCache.get(id);
    if (kept && this.now() - kept.at < trybeCacheMs(kept.answer)) return kept.answer;
    const answer = await this.get<Record<string, unknown>>(`${TRYBE_SUBMISSIONS_PATH}/${id}`, {}, { fresh: true });
    let result: TrybeAnswer<TrybeSubmissionInfo>;
    if (trybeFailed(answer)) result = answer;
    else {
      const body = (answer as { body: Record<string, unknown> }).body;
      const info = trybeSubmissionInfo(body?.['data'] && typeof body['data'] === 'object' ? body['data'] : body);
      result = info ? { ok: true, body: info } : { ok: false, reason: 'not_found' };
    }
    if (this.infoCache.size > 500) this.infoCache.clear();
    this.infoCache.set(id, { at: this.now(), answer: result });
    return result;
  }

  /**
   * LP-354: a fresh media link for one submission (Get a submission, never cached or kept), only
   * when it is under Trybe's storage prefix for our brand (`trybeMediaLink`).
   */
  async submissionMedia(id: string): Promise<TrybeAnswer<CreatorVideoMedia>> {
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) return { ok: false, reason: 'not_found' };
    const answer = await this.get<Record<string, unknown>>(`${TRYBE_SUBMISSIONS_PATH}/${id}`, {}, { fresh: true });
    if (trybeFailed(answer)) return answer;
    const body = (answer as { body: Record<string, unknown> }).body;
    const link = trybeMediaLink(body?.['data'] && typeof body['data'] === 'object' ? body['data'] : body);
    return link ? { ok: true, body: link } : { ok: false, reason: 'not_found' };
  }

  /**
   * LP-331: every link code we know of and its creator, from every page of List submissions.
   * There is no lookup from a code alone. A page that fails after the first leaves the map
   * `partial`: codes it would have held show as unknown, and nothing is paid for them.
   */
  async codeCreators(): Promise<TrybeAnswer<{ codes: Record<string, TrybeCodeCreator>; partial: boolean }>> {
    const answer = await this.submissions();
    if (trybeFailed(answer)) return answer;
    const { items, partial } = (answer as { body: { items: TrybeSubmissionInfo[]; partial: boolean } }).body;
    const codes: Record<string, TrybeCodeCreator> = {};
    for (const item of items) codes[item.code] = item.creator;
    return { ok: true, body: { codes, partial } };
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
