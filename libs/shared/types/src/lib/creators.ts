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
  /**
   * LP-344: whether their application is linked to their Trybe creator (by them or the developer).
   * Only for a pending or approved application.
   */
  trybeLink?: CreatorTrybeLinkState;
}

/** LP-349: what matched a Trybe creator to an application. */
export type CreatorLinkReason = 'name' | 'instagram' | 'tiktok';
export interface CreatorSelfLink {
  kind: 'auto' | 'code';
  creatorName: string;
  /** The code pasted (`code` only). */
  code?: string;
  reason?: CreatorLinkReason;
  at: string;
}

export const CREATOR_TRYBE_LINK_STATES = ['none', 'linked'] as const;
export type CreatorTrybeLinkState = (typeof CREATOR_TRYBE_LINK_STATES)[number];

/** LP-344: `POST /creators/me/trybe`: the Trybe link (or its code) the creator pasted. */
export interface CreatorSelfLinkInput {
  link: string;
}
export const CREATOR_SELF_LINK_MAX = 500;
/** Link attempts a person may make per UTC day. */
export const CREATOR_SELF_LINK_PER_DAY = 10;
/** Error codes `POST /creators/me/trybe` answers with. */
export const CREATOR_SELF_LINK_CODES = ['UNREADABLE_LINK', 'TRYBE_PAGE_LINK', 'UNKNOWN_CODE', 'TRYBE_UNAVAILABLE', 'TRYBE_TAKEN', 'ALREADY_LINKED', 'WRONG_STATUS', 'TOO_MANY_TRIES'] as const;
/** Where the creator program is reached by email. */
export const CREATOR_CONTACT = 'creators@lifeportal.one';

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
  /**
   * Present when the link was not made by the developer: `auto` (LP-349, an exact match of name or
   * handle, `reason` says which) or `code` (LP-344, the creator pasted a link code; `reason` when
   * Trybe's name or a handle also matches, absent when it differs). Trybe's name, and when.
   */
  trybeSelfLink?: CreatorSelfLink;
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

// ---- LP-331: Manual Bonuses ---------------------------------------------------------------

/** The commission paid on a creator's customers' Plus payments, in basis points (2000 = 20%). */
export const CREATOR_BONUS_RATE_DEFAULT_BP = 2000;
/** A payment counts in a list only once it is this many days old (refund time). */
export const CREATOR_BONUS_SETTLE_DAYS = 14;
/** Trybe credits a payment itself only within this many days of the customer's last click. */
export const TRYBE_CREDIT_DAYS = 7;

/** One payment owed as a bonus: a reported Plus payment Trybe did not credit. */
export interface CreatorBonusPayment {
  /** The payment's row (never an account). */
  id: string;
  paidAt: string;
  amountCents: number;
  /** Refunded before any bonus covered it: taken off before the commission. */
  refundedCents: number;
  commissionCents: number;
}

/** A refund of a payment a sent bonus already covered, taken off this list. */
export interface CreatorBonusDeduction {
  id: string;
  refundedAt: string;
  cents: number;
}

/** One creator's bonus in one currency. Money stays in the payments' currency. */
export interface CreatorBonusLine {
  currency: string;
  /** Settled for 14 days, not credited by Trybe, not in a sent bonus. */
  payments: CreatorBonusPayment[];
  grossCents: number;
  deductions: CreatorBonusDeduction[];
  deductedCents: number;
  /** What to send: gross less deductions, never below zero. */
  amountCents: number;
  /** Refunds still to take off a later list (deductions were more than this list's gross). */
  carryCents: number;
  /** Owed but not settled yet: they join a later list. */
  waiting: { count: number; commissionCents: number; settlesOn?: string };
}

/** What Trybe's creator performance says the creator earned over the same days, to compare. */
export interface CreatorBonusCrossCheck {
  start: string;
  end: string;
  earningsCents?: number;
  trybeConversions?: number;
  /** LP-333: Trybe's GMV for the days (USD cents). */
  trybeGmvCents?: number;
  /** LP-333: the payments we expect Trybe credited on those days (within 7 days of a known click). */
  expectedConversions: number;
  /** Their gross amounts, per currency, never converted. */
  expectedGmv: { currency: string; cents: number }[];
  unavailable?: TrybeUnavailable;
}

/**
 * LP-333: why a creator's bonus waits for the developer's explicit confirm: Trybe credited more
 * than the clicks we know explain (a payment listed here may be Trybe's already), or its figures
 * could not be read.
 */
export interface CreatorBonusHold {
  why: 'conversions' | 'gmv' | 'unavailable';
  extraConversions?: number;
  /** USD cents. */
  extraGmvCents?: number;
}

export interface CreatorBonusCreator {
  /** Trybe's `creator_<uuid>`. */
  creatorId: string;
  name: string;
  lines: CreatorBonusLine[];
  trybe?: CreatorBonusCrossCheck;
  /** LP-333: Mark as sent needs `acknowledgeMismatch`. */
  held?: CreatorBonusHold;
}

/** LP-333: the warning a held bonus shows. */
export function creatorBonusHoldText(hold: CreatorBonusHold): string {
  if (hold.why === 'conversions') {
    const n = hold.extraConversions ?? 0;
    return `Trybe credited ${n} more payment${n === 1 ? '' : 's'} than we expected. One listed here may already be paid by Trybe: check before sending, or send less.`;
  }
  if (hold.why === 'gmv') return `Trybe credited ${((hold.extraGmvCents ?? 0) / 100).toFixed(2)} USD more in sales than we expected. Check before sending, or send less.`;
  return "Trybe's own figures could not be read, so this bonus could not be checked against them.";
}

/** A bonus marked as sent. */
export interface CreatorBonusSent {
  id: string;
  creatorId: string;
  creatorName: string;
  /** YYYY-MM it was sent in. */
  period: string;
  currency: string;
  amountCents: number;
  payments: number;
  sentAt: string;
  /** LP-333: it was held, and the developer confirmed it anyway. */
  heldWhy?: CreatorBonusHold['why'];
}

/** Menu → Creators → Bonuses to send (developer only). */
export interface CreatorBonusList {
  rateBp: number;
  creators: CreatorBonusCreator[];
  /** Codes on accounts that Trybe's submissions do not name: nothing is listed for them. */
  unknownCodes: { code: string; payments: number }[];
  /** Payments Trybe credited itself (within 7 days of the click): not bonuses. */
  credited: number;
  /** Trybe's submissions could not be read; no creator can be named. */
  codesUnavailable?: TrybeUnavailable;
  /** Some pages of Trybe's submissions could not be read. */
  codesPartial?: boolean;
  /** The most recent bonuses marked as sent. */
  history: CreatorBonusSent[];
}

export interface CreatorBonusMarkInput {
  creatorId: string;
  currency: string;
  /** Chosen by the browser, once per press: a repeat answers the same bonus. */
  requestId: string;
  /** The payments the list showed; it must still be exactly these. */
  paymentIds: string[];
  amountCents: number;
  /** LP-333: the developer confirmed sending a held bonus. */
  acknowledgeMismatch?: boolean;
}

export interface CreatorBonusRateInput {
  rateBp: number;
}

// ---- LP-332: how each creator and each of their videos performs ---------------------------

/** An amount in one currency, in minor units. Never converted. */
export interface CreatorMoney {
  currency: string;
  cents: number;
}

/** Paying customers who could have reached a month, and how many still paid for it. */
export interface CreatorRetention {
  eligible: number;
  retained: number;
}

/** From link visit to money, for one code or summed over a creator's codes. Counts only. */
export interface CreatorFunnel {
  /** Opens of `/join?trybe=<code>`. */
  visits: number;
  /** Accounts made through the link (pages left out). */
  signups: number;
  /** Of those, how many started the free week. */
  trials: number;
  /** Of those, how many made at least one real Plus payment (not refunded in full). */
  paying: number;
  /** Their reported Plus payments, less refunds, per currency (gross of tax, like the reports to Trybe). */
  revenue: CreatorMoney[];
  /** Still paying in month 2 and in month 3 (yearly plans count as paying). */
  month2: CreatorRetention;
  month3: CreatorRetention;
}

export interface CreatorBonusTotals {
  /** Settled and ready to send now. */
  owed: CreatorMoney[];
  /** Owed, not 14 days old yet. */
  waiting: CreatorMoney[];
  /** Marked as sent. */
  sent: CreatorMoney[];
}

/** Trybe's own credit to the creator since they joined (at most 365 days), USD cents. */
export interface CreatorTrybeCredit {
  start?: string;
  end?: string;
  earningsCents?: number;
  trybeConversions?: number;
  trybeGmvCents?: number;
  unavailable?: TrybeUnavailable;
}

export interface CreatorStatsRow {
  creatorId: string;
  name: string;
  avatarUrl?: string;
  /** Submissions (videos) of theirs we know a code of. */
  submissions: number;
  funnel: CreatorFunnel;
  /** LP-355: of `funnel`, what came through their bio link (`via=bio`). */
  bio?: CreatorFunnel;
  bonus: CreatorBonusTotals;
  trybe: CreatorTrybeCredit;
}

/** Menu → Creators → Performance (developer only). */
export interface CreatorStatsList {
  creators: CreatorStatsRow[];
  /** Codes on accounts or visits that Trybe's submissions do not name, summed. */
  unknown?: { codes: number; funnel: CreatorFunnel };
  codesUnavailable?: TrybeUnavailable;
  codesPartial?: boolean;
}

export interface CreatorSubmissionStats {
  code: string;
  /** From Trybe, when the submission carries one (`https://` only). */
  videoUrl?: string;
  /** From Trybe, when it gives any; otherwise not available. */
  views?: number;
  title?: string;
  platform?: string;
  submittedAt?: string;
  status?: string;
  /** LP-352: Trybe's poster frame (https, cdn.jointrybe.com only). */
  thumbnailUrl?: string;
  /** LP-352: the first sentence of the transcript, plain text, at most about 120 characters. */
  firstLine?: string;
  funnel: CreatorFunnel;
}

export interface CreatorStatsDetail {
  creator: { id: string; name: string; avatarUrl?: string; joinedAt?: string };
  funnel: CreatorFunnel;
  /** LP-355: of `funnel`, what came through their bio link, and its name when they have one. */
  bio?: CreatorFunnel;
  bioName?: string;
  bonus: CreatorBonusTotals;
  trybe: CreatorTrybeCredit;
  /** Their bonuses marked as sent, newest first. */
  history: CreatorBonusSent[];
  submissions: CreatorSubmissionStats[];
  /** LP-345: their submissions Trybe has not given a code yet. */
  uncoded?: { id: string; videoUrl?: string; title?: string; platform?: string; submittedAt?: string; thumbnailUrl?: string }[];
  codesPartial?: boolean;
}

/** LP-345: a video's link to share: our join page with its Trybe code. */
export const CREATOR_SHARE_BASE = 'https://lifeportal.one/join?trybe=';
export const creatorShareUrl = (code: string) => `${CREATOR_SHARE_BASE}${encodeURIComponent(code)}`;

// ---- LP-343: the creator's own page (Menu → Creator) ---------------------------------------

/** From link visit to paying, for one of the creator's videos or all of them. Counts only. */
export interface MyCreatorCounts {
  visits: number;
  signups: number;
  trials: number;
  paying: number;
}

/** One of the creator's videos (a Trybe submission, one link code). */
export interface MyCreatorVideo {
  /** Absent (LP-345) while Trybe has not given the submission its code: no link, no counts yet. */
  code?: string;
  /** LP-345: the link to share, `https://lifeportal.one/join?trybe=<code>`, when it has a code. */
  shareUrl?: string;
  /** LP-352: Trybe's poster frame (https, cdn.jointrybe.com only). */
  thumbnailUrl?: string;
  /** LP-352: the first sentence of the transcript, plain text (creator-written: never as HTML). */
  firstLine?: string;
  /** From Trybe, when the submission carries one (`https://` only). */
  videoUrl?: string;
  title?: string;
  platform?: string;
  submittedAt?: string;
  counts: MyCreatorCounts;
}

/** A monthly bonus sent to them through Trybe. */
export interface MyCreatorBonus {
  /** YYYY-MM-DD it was sent. */
  date: string;
  currency: string;
  amountCents: number;
}

/**
 * `GET /creators/me/stats`: an approved creator's own results. Counts and amounts only: never a
 * person, an account, revenue per customer or another creator's numbers. `linked: false` until the
 * developer links their application to their Trybe creator.
 */
export type MyCreatorStats =
  | { linked: false }
  | {
      linked: true;
      /** LP-355: their bio link and what came through it (part of `totals`). */
      bioLink?: MyCreatorBioLink;
      totals: MyCreatorCounts;
      videos: MyCreatorVideo[];
      bonuses: {
        /** Sent, newest first. */
        sent: MyCreatorBonus[];
        /** Owed now (sent with the next monthly bonus). */
        owed: CreatorMoney[];
        /** Owed once the payments are 14 days old (refund time). */
        waiting: CreatorMoney[];
      };
      /** What Trybe paid them directly (payments within 7 days of a click), USD cents. */
      trybe: { start?: string; end?: string; earningsCents?: number; conversions?: number; unavailable?: TrybeUnavailable };
      /** The commission, in basis points (2000 = 20%). */
      rateBp: number;
      /** Some pages of Trybe's submissions could not be read: some videos are missing. */
      partial?: boolean;
      /** Trybe's submissions could not be read at all. */
      unavailable?: TrybeUnavailable;
    };

// ---- LP-354: playing a creator's video ------------------------------------------------------

/**
 * Where Trybe's signed video links live (checked against a real submission, 2026-12-12): its
 * Cloudflare R2 account host, path-style, the bucket, then our brand's folder. The API answers a
 * link only under this prefix, and the web CSP's `media-src` allows only this prefix. A change on
 * Trybe's side fails closed: the video says it can't play here.
 */
export const TRYBE_MEDIA_HOST = '4991765639dfe49e1fc09eceaab40466.r2.cloudflarestorage.com';
export const TRYBE_MEDIA_PATH = '/ugc-haus-beta/brands/3871d1c8-9729-426f-aaa1-432b02523624/';
export const TRYBE_MEDIA_PREFIX = `https://${TRYBE_MEDIA_HOST}${TRYBE_MEDIA_PATH}`;

/** `GET /creators/me/videos/:code/media` (and the developer's twin): a fresh, short-lived link. Never stored. */
export interface CreatorVideoMedia {
  url: string;
  /** ISO; Trybe's links last about 20 minutes. */
  expiresAt?: string;
}

// ---- LP-355: the creator's bio link -----------------------------------------------------------

/** `https://lifeportal.one/c/<name>`: one link for a bio, to the creator's newest approved video's code. */
export const CREATOR_BIO_BASE = 'https://lifeportal.one/c/';
export const CREATOR_BIO_NAME_PATTERN = /^[a-z0-9_]{3,30}$/;
/** A changed name keeps working this long. */
export const CREATOR_BIO_OLD_NAME_DAYS = 90;

export interface MyCreatorBioLink {
  name: string;
  url: string;
  /** The name may be changed once. */
  canChange: boolean;
  counts: MyCreatorCounts;
}

/** `PUT /creators/me/bio-name`. */
export interface CreatorBioNameInput {
  name: string;
}

/** `GET /public/creators/bio/:name`: the code to send a visitor to /join with, if any. */
export interface CreatorBioTarget {
  code?: string;
}
