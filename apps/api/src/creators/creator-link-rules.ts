import { CREATOR_SELF_LINK_MAX, type CreatorHandles } from '@life-portal/shared-types';
import { cleanTrybeCode } from '../billing/trybe-rules';

/**
 * LP-344: the rules for a creator linking their own application to their Trybe creator, pure so
 * they are tested on their own. A creator link's code is public (anyone who saw the video has it),
 * so a code proves nothing about who pastes it: only an exact match of names links without the
 * developer.
 */

/** A name or handle for comparing: lower case, without `@`, spaces, punctuation or symbols. */
export function normaliseCreatorName(value: string | undefined): string {
  return (value ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

/** Shorter than this after normalising, a name never matches (too easy to share by chance). */
export const MATCH_MIN_LENGTH = 3;

/**
 * Whether Trybe's creator is the applicant: the creator's name or one of their handles equals the
 * applicant's Trybe name or one of their handles, after `normaliseCreatorName`. Exact equality,
 * never fuzzy; the applicant's own name is not compared (names are shared by many people).
 */
export function trybeCreatorMatches(applicant: { trybeName?: string; handles?: CreatorHandles }, creator: { name: string; handles?: string[] }): boolean {
  const theirs = new Set(
    [applicant.trybeName, applicant.handles?.instagram, applicant.handles?.tiktok, applicant.handles?.youtube]
      .map(normaliseCreatorName)
      .filter((value) => value.length >= MATCH_MIN_LENGTH),
  );
  return [creator.name, ...(creator.handles ?? [])].map(normaliseCreatorName).some((value) => value.length >= MATCH_MIN_LENGTH && theirs.has(value));
}

/** LP-345: what a Trybe submission id may look like (Trybe's are 25-character cuids). */
export const TRYBE_SUBMISSION_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

/**
 * What the creator pasted, as something to look up: a link code itself (`AbCd1234`), a `trybe=`
 * parameter anywhere in it (`https://lifeportal.one/join?trybe=AbCd1234`, or any address that
 * carries it), or (LP-345) the submission id of Trybe's share link
 * (`https://jointrybe.com/s/<id>`, with or without `www.` or the scheme). `unreadable`: any other
 * link (the server never opens one), or nothing that looks like a code.
 */
export function trybeCodeFromPaste(value: unknown): { code: string } | { submissionId: string } | { unreadable: true } {
  if (typeof value !== 'string') return { unreadable: true };
  const text = value.trim().slice(0, CREATOR_SELF_LINK_MAX);
  const shared = /(?:^|[\s/(<"'])(?:https?:\/\/)?(?:www\.)?jointrybe\.com\/s\/([^/?#\s]+)/i.exec(text)?.[1];
  if (shared) return TRYBE_SUBMISSION_ID_PATTERN.test(shared) ? { submissionId: shared } : { unreadable: true };
  const bare = cleanTrybeCode(text);
  if (bare) return { code: bare };
  const param = /[?&#]trybe=([^&#\s]+)/i.exec(text)?.[1];
  if (param) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(param);
    } catch {
      return { unreadable: true };
    }
    const code = cleanTrybeCode(decoded);
    if (code) return { code };
  }
  return { unreadable: true };
}

/** Handle-like fields a Trybe creator object may carry. Trybe documents `id` and `name` only. */
export const TRYBE_HANDLE_FIELDS = ['handle', 'username', 'instagram', 'instagram_handle', 'tiktok', 'tiktok_handle', 'youtube', 'youtube_handle'];

/**
 * The handles on a Trybe creator object, read only when present: the fields above, and
 * `socials`/`social_handles` as an object of strings or a list of `{ handle | username }`.
 */
export function trybeCreatorHandles(value: unknown): string[] {
  if (!value || typeof value !== 'object') return [];
  const creator = value as Record<string, unknown>;
  const out: string[] = [];
  const add = (item: unknown) => {
    if (typeof item === 'string' && item.trim() && item.length <= 200) out.push(item.trim());
  };
  for (const field of TRYBE_HANDLE_FIELDS) add(creator[field]);
  for (const field of ['socials', 'social_handles']) {
    const nested = creator[field];
    if (Array.isArray(nested)) {
      for (const item of nested.slice(0, 20)) {
        if (!item || typeof item !== 'object') continue;
        add((item as Record<string, unknown>)['handle']);
        add((item as Record<string, unknown>)['username']);
      }
    } else if (nested && typeof nested === 'object') for (const item of Object.values(nested).slice(0, 20)) add(item);
  }
  return [...new Set(out)];
}
