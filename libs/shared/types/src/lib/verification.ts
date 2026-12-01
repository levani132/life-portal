/**
 * LP-90: the verified mark for a person. A person on Plus asks for it with the name they are
 * known by and links that show the account is theirs; the owner reviews by hand. No identity
 * document is taken or stored.
 */
export const VERIFICATION_STATUSES = ['none', 'pending', 'approved', 'declined', 'lapsed'] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const VERIFICATION_LINKS_MAX = 3;
export const VERIFICATION_NAME_MAX = 80;
export const VERIFICATION_NOTE_MAX = 500;
export const VERIFICATION_REASON_MAX = 300;

export interface VerificationRequestInput {
  /** The name the person is known by: what the mark vouches for. */
  name: string;
  /** One to three https links (a site, a public profile) that name this account or link back to it. */
  links: string[];
  note?: string;
}

/** What a person sees about their own verification. */
export interface MyVerification {
  /** `lapsed`: it was approved, and the display name was changed since, so the mark is gone. */
  status: VerificationStatus;
  /** On Plus today: needed to ask, and for an approved mark to show. */
  plus: boolean;
  name?: string;
  links?: string[];
  note?: string;
  /** Why it was declined, in the reviewer's words. */
  reason?: string;
}

/** One request, as the owner reviews it (Menu → People). */
export interface VerificationReview {
  userId: string;
  displayName: string;
  username: string;
  name: string;
  links: string[];
  note?: string;
  requestedAt: string;
}

export const VERIFICATION_ERROR_CODES = ['PLUS_NEEDED', 'ALREADY_ASKED', 'NO_REQUEST'] as const;
