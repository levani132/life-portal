/**
 * LP-262: Microsoft PhotoDNA Cloud Service, which matches photos against databases of known child
 * sexual abuse material (NCMEC, the Canadian Centre's Cybertip.ca, industry hash sharing). Pure:
 * how many hashes go in one request, and what an answer says. The photos themselves never go to
 * Microsoft: each is first turned into a PhotoDNA Edge Hash (about 1 KB, which cannot be turned
 * back into a picture) on our server, and only the hashes are sent.
 */

/** The flagged category a match adds to a check, which holds the post (`IMAGE_HOLD_CATEGORIES`). */
export const KNOWN_ABUSE_MATCH = 'known-abuse-match';

/** At most this many hashes in one `MatchHash` request (Microsoft, 2026-12-07). */
export const PHOTODNA_BATCH = 5;

/** `Status.Code` of a hash that was checked. */
const PHOTODNA_OK = 3000;

/** One photo that matched known material: Microsoft's details, which a report to NCMEC carries. */
export interface KnownImageMatch {
  /** Which of the photos sent (their order in the check). */
  index: number;
  /** The hash database that matched ("NCMEC", "CCA", ...; "Test" for Microsoft's test hash). */
  source: string;
  /** Its categories, as the database names them (for example "A1"). */
  violations: string[];
  /** The database's own id for the known image, when it gives one. */
  matchId?: string;
  /** How close the hashes were (smaller is closer). */
  distance?: number;
  /** Microsoft's id for the request, for a question to their support. */
  trackingId?: string;
}

export class PhotoDnaAnswerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PhotoDnaAnswerError';
  }
}

interface MatchFlag {
  Source?: unknown;
  Violations?: unknown;
  MatchDistance?: unknown;
  AdvancedInfo?: { Key?: unknown; Value?: unknown }[];
}
interface MatchResult {
  Status?: { Code?: unknown; Description?: unknown };
  IsMatch?: unknown;
  MatchDetails?: { MatchFlags?: MatchFlag[] };
  TrackingId?: unknown;
}

/**
 * What a `MatchHash` answer for `sent` hashes says, starting at photo `offset`. Throws
 * `PhotoDnaAnswerError` when it cannot be read, when it answers for a different number of
 * hashes, or when any hash was not checked: a photo that was not checked is never taken as clean
 * (the caller keeps the post held and tries again).
 */
export function readMatchHashAnswer(answer: unknown, sent: number, offset = 0): KnownImageMatch[] {
  const results = (answer as { MatchResults?: unknown } | null)?.MatchResults;
  if (!Array.isArray(results)) throw new PhotoDnaAnswerError('The PhotoDNA answer has no results.');
  if (results.length !== sent) throw new PhotoDnaAnswerError(`PhotoDNA answered for ${results.length} of ${sent} hashes.`);
  const matches: KnownImageMatch[] = [];
  results.forEach((raw, position) => {
    const result = raw as MatchResult;
    const code = result?.Status?.Code;
    if (code !== PHOTODNA_OK) throw new PhotoDnaAnswerError(`PhotoDNA could not check a hash (status ${typeof code === 'number' ? code : 'missing'}).`);
    if (result.IsMatch !== true) return;
    const flags = Array.isArray(result.MatchDetails?.MatchFlags) ? result.MatchDetails.MatchFlags : [];
    const trackingId = typeof result.TrackingId === 'string' ? result.TrackingId : undefined;
    // A match with no details is still a match.
    if (!flags.length) {
      matches.push({ index: offset + position, source: 'unknown', violations: [], ...(trackingId ? { trackingId } : {}) });
      return;
    }
    for (const flag of flags) {
      const matchId = flag.AdvancedInfo?.find((info) => info?.Key === 'MatchId')?.Value;
      matches.push({
        index: offset + position,
        source: typeof flag.Source === 'string' && flag.Source ? flag.Source : 'unknown',
        violations: Array.isArray(flag.Violations) ? flag.Violations.filter((each): each is string => typeof each === 'string') : [],
        ...(typeof matchId === 'string' && matchId ? { matchId } : {}),
        ...(typeof flag.MatchDistance === 'number' && Number.isFinite(flag.MatchDistance) ? { distance: flag.MatchDistance } : {}),
        ...(trackingId ? { trackingId } : {}),
      });
    }
  });
  return matches;
}

/** The hashes of a check in requests of at most `PHOTODNA_BATCH`, each with where it starts. */
export function photoDnaBatches<T>(items: readonly T[]): { offset: number; items: T[] }[] {
  const batches: { offset: number; items: T[] }[] = [];
  for (let offset = 0; offset < items.length; offset += PHOTODNA_BATCH) batches.push({ offset, items: items.slice(offset, offset + PHOTODNA_BATCH) });
  return batches;
}
