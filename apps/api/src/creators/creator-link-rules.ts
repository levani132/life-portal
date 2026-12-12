import { CREATOR_SELF_LINK_MAX, type CreatorHandles, type CreatorLinkReason } from '@life-portal/shared-types';
import { cleanTrybeCode } from '../billing/trybe-rules';

/**
 * LP-344 / LP-349: the rules for linking a creator's application to their Trybe creator, pure so
 * they are tested on their own. Trybe's creator object has `id`, `name` and `instagram` and
 * `tiktok` usernames (often null); a creator never sees their videos' codes in Trybe, and Trybe's
 * `jointrybe.com/s/…` share link carries an id the Brand API never returns. So the normal way is
 * automatic: an exact match of names or handles (`autoMatch`).
 */

/** A name or handle for comparing: lower case, without `@`, spaces, punctuation or symbols. */
export function normaliseCreatorName(value: string | null | undefined): string {
  return (value ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

/** Shorter than this after normalising, a name never matches (too easy to share by chance). */
export const MATCH_MIN_LENGTH = 3;

const usable = (value: string | null | undefined) => {
  const clean = normaliseCreatorName(value);
  return clean.length >= MATCH_MIN_LENGTH ? clean : undefined;
};

export interface LinkApplicant {
  name?: string;
  trybeName?: string;
  handles?: CreatorHandles;
}
export interface LinkCandidate {
  id: string;
  name: string;
  instagram?: string;
  tiktok?: string;
}

/**
 * Why a Trybe creator is this applicant, or undefined: Trybe's name equals the application's
 * Trybe name or name (`name`), or Trybe's Instagram (`instagram`) or TikTok (`tiktok`) username
 * equals one of the applicant's handles. Exact equality after `normaliseCreatorName`, never fuzzy.
 */
export function matchReason(applicant: LinkApplicant, creator: LinkCandidate): CreatorLinkReason | undefined {
  const names = new Set([applicant.trybeName, applicant.name].map(usable).filter((value): value is string => !!value));
  const handles = new Set(
    [applicant.handles?.instagram, applicant.handles?.tiktok, applicant.handles?.youtube].map(usable).filter((value): value is string => !!value),
  );
  const name = usable(creator.name);
  if (name && names.has(name)) return 'name';
  const instagram = usable(creator.instagram);
  if (instagram && handles.has(instagram)) return 'instagram';
  const tiktok = usable(creator.tiktok);
  if (tiktok && handles.has(tiktok)) return 'tiktok';
  return undefined;
}

/**
 * LP-349: the Trybe creator to link automatically, or undefined. Only when **exactly one** of the
 * program's creators matches (`matchReason`), not counting the ones this application was unlinked
 * from (`skip`, so an unlink is not undone), and that one is not linked to another account
 * (`taken`). Several matches, a taken match or none: the developer links by hand.
 */
export function autoMatch(
  applicant: LinkApplicant,
  creators: LinkCandidate[],
  options: { taken: ReadonlySet<string>; skip: ReadonlySet<string> },
): { creator: LinkCandidate; reason: CreatorLinkReason } | undefined {
  const matches = creators.flatMap((creator) => {
    if (options.skip.has(creator.id)) return [];
    const reason = matchReason(applicant, creator);
    return reason ? [{ creator, reason }] : [];
  });
  const ids = new Set(matches.map((match) => match.creator.id));
  if (ids.size !== 1) return undefined;
  const [match] = matches;
  return options.taken.has(match.creator.id) ? undefined : match;
}

/**
 * What the creator pasted (the fallback behind "Did we send you a code?"): a link code itself
 * (`AbCd1234`), or a `trybe=` parameter anywhere in it (`https://lifeportal.one/join?trybe=…`).
 * `trybePage`: Trybe's share page (`jointrybe.com/s/…`), which carries no code and an id the
 * Brand API never returns (LP-349). `unreadable`: anything else. The server never opens a link.
 */
export function trybeCodeFromPaste(value: unknown): { code: string } | { trybePage: true } | { unreadable: true } {
  if (typeof value !== 'string') return { unreadable: true };
  const text = value.trim().slice(0, CREATOR_SELF_LINK_MAX);
  if (/(?:^|[\s/(<"'])(?:https?:\/\/)?(?:www\.)?jointrybe\.com\/s\//i.test(text)) return { trybePage: true };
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
