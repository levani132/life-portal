/**
 * LP-279 (spec 063): the creator program. A person applies on `/creators`; the developer approves
 * (free Plus while they are a LifePortal creator, source `creator`), declines or later revokes, and
 * links the creator to their Trybe creator to read their commission figures.
 */

export const CREATOR_STATUSES = ['pending', 'approved', 'declined', 'revoked'] as const;
export type CreatorStatus = (typeof CREATOR_STATUSES)[number];

export const CREATOR_NAME_MAX = 80;
export const CREATOR_HANDLE_MAX = 60;
export const CREATOR_TRYBE_NAME_MAX = 120;
export const CREATOR_NOTE_MAX = 600;
export const CREATOR_REASON_MAX = 300;

/** At least one. A handle is what the person typed, trimmed, without a leading `@`. */
export interface CreatorHandles {
  instagram?: string;
  tiktok?: string;
  youtube?: string;
}

export interface CreatorApplicationInput {
  name: string;
  handles: CreatorHandles;
  /**
   * The name or email the person uses on Trybe, so the developer can find them there. Optional
   * (LP-294): someone not on Trybe yet applies without it; the developer links them later.
   */
  trybeName?: string;
  note?: string;
}

/** What the applicant sees on `/creators`. `none`: they have not applied. */
export interface MyCreatorApplication {
  status: 'none' | CreatorStatus;
  name?: string;
  handles?: CreatorHandles;
  trybeName?: string;
  note?: string;
  /** Why it was declined or revoked, when the developer said. */
  reason?: string;
  appliedAt?: string;
  decidedAt?: string;
  /** The last day of creator Plus (YYYY-MM-DD), when the approval set one. */
  plusUntil?: string;
}

/** One application in Menu → Creators (developer only). */
export interface CreatorReview {
  userId: string;
  displayName: string;
  username: string;
  name: string;
  handles: CreatorHandles;
  /** Absent when they did not give one (LP-294). */
  trybeName?: string;
  note?: string;
  status: CreatorStatus;
  appliedAt: string;
  decidedAt?: string;
  reason?: string;
  /** Creator Plus as the entitlement holds it now; only for an approved creator. */
  plus?: { active: boolean; since?: string; until?: string };
  trybeCreatorId?: string;
}

export interface CreatorApproveInput {
  /** YYYY-MM-DD; absent: while they are a creator. */
  plusUntil?: string;
}
export interface CreatorReasonInput {
  reason?: string;
}
export interface CreatorTrybeLinkInput {
  /** `creator_<uuid>` from Trybe's creator list; null unlinks. */
  trybeCreatorId: string | null;
}

/** Why Trybe's figures cannot be shown. */
export const TRYBE_UNAVAILABLE = ['key_missing', 'invalid_key', 'not_enabled', 'rate_limited', 'not_found', 'not_linked', 'error'] as const;
export type TrybeUnavailable = (typeof TRYBE_UNAVAILABLE)[number];

export const TRYBE_UNAVAILABLE_TEXT: Record<TrybeUnavailable, string> = {
  key_missing: 'The Trybe API key is not set on the server (TRYBE_BRAND_API_KEY).',
  invalid_key: 'Trybe did not accept the API key.',
  not_enabled: 'The Brand API is not enabled for this brand on Trybe.',
  rate_limited: 'Trybe is limiting requests; try again in a few minutes.',
  not_found: 'Trybe does not list this creator as active for the brand.',
  not_linked: 'Link this creator to their Trybe creator to see Trybe figures.',
  error: 'Trybe could not be reached.',
};

export interface TrybeCreatorOption {
  id: string;
  name: string;
  /** Trybe's public CDN address; shown, never stored. */
  avatarUrl?: string;
}

export interface TrybeCreatorList {
  creators: TrybeCreatorOption[];
  unavailable?: TrybeUnavailable;
}

/** Trybe's own figures for a date range. Money is USD cents; ad-platform numbers are left out. */
export interface TrybeFigures {
  startDate: string;
  endDate: string;
  earningsCents: number;
  trybeConversions: number;
  trybeGmvCents: number;
  newSubmissions: number;
  lastSubmissionAt?: string;
}

export interface CreatorPerformance {
  creator?: TrybeCreatorOption & { joinedAt?: string };
  last30?: TrybeFigures;
  /** Since they joined on Trybe, at most 365 days. */
  sinceJoined?: TrybeFigures;
  unavailable?: TrybeUnavailable;
}
