# Feature Specification: Creator program

**Feature Branch**: `claude/eloquent-fermat-cz2s4d` (main)

**Created**: 2026-12-08

**Status**: Built (LP-279)

**Input**: Owner, 2026-12-08. Creators who work with us through Trybe apply on our site, the
developer approves them by hand, and an approved creator gets Plus free while they are a
LifePortal creator. Their commission is paid by Trybe; the developer reads their figures from
Trybe's read-only Brand API. Follows spec 061 (consent) and spec 062 (`/join`, Trybe attribution).

## Goal

A public page explains the program and, signed in, takes one application per account. Approval is
a deliberate second way to have Plus (besides a payment and the developer's gift): its own
entitlement source, `creator`, honoured by the tier exactly like a paid Plus.

## Decisions (owner)

1. **`/creators`** (public, never inside the portal shell, no tracking script, not a consent page):
   what LifePortal is; what creators get (free Plus while they are a creator; commission through
   Trybe, which is free for creators); how it works (apply, join our program on Trybe, post and
   link people to lifeportal.one/join with their Trybe link). Step 2 welcomes creators not on
   Trybe yet: "Not on Trybe yet? Creating a creator account is free.", linking to our program on
   Trybe (`NEXT_PUBLIC_TRYBE_PROGRAM_URL`, public; unset: https://jointrybe.com) (LP-294). Signed out: "Sign in or create an account to apply",
   with sign-in returning to `/creators` (`/login?next=/creators`) and the sign-up form returning
   there. Signed in: name, Instagram/TikTok/YouTube handles (at least one), the name or email they
   use on Trybe (optional since LP-294: the developer links the Trybe creator later), a short note. One application per account; afterwards the page shows its status
   (waiting / approved / declined / ended) and any reason. Visiting or applying grants nothing.
2. **Menu → People and content → Creators** (developer only, `requireDeveloper`): applications,
   waiting first (oldest first), then approved, declined and revoked. Actions: **Approve** (creator
   Plus from now, no end date unless one is chosen), **Decline** (optional reason shown to the
   applicant), **Revoke Plus** for an approved creator (optional reason), **Link to a Trybe
   creator** (picked from `GET /v1/creators`, name and avatar; the Trybe id is stored).
3. **Figures per linked creator** from `GET /v1/creator-performance?creator_id=…`: the last 30
   complete UTC days, and since they joined Trybe (at most 365 days, Trybe's limit), both ending
   yesterday: earnings, Trybe conversions, Trybe GMV, new submissions, last submission. Integer
   cents in code, dollars on screen. Ad-platform figures (spend, purchases, purchase value, ROAS) are
   never read into ours and never added to Trybe GMV. `TRYBE_BRAND_API_KEY` (server only); without
   it, or when Trybe refuses, the page works and says why (key missing, key refused, not enabled,
   rate limited, creator not listed, Trybe unreachable). Answers cached five minutes (a refusal one
   minute).
4. **Telling the creator**: a personal notification (`creatorProgram`, `remind()`: the decision is
   the app's, no member's) on approval ("You're a LifePortal creator: Plus is on"), decline and
   revoke; the reason only on `/creators`, never on the lock screen. Menu → AI this month shows
   "Plus (creator)" with the end date if any.
5. **No assistant tool**: this is developer administration, not a page feature.

## Data

`creator_applications` (owned: deleted and exported with the account): `userId` (unique), `name`,
`handles { instagram?, tiktok?, youtube? }`, `trybeName?`, `note?`, `status`
(`pending`/`approved`/`declined`/`revoked`), `appliedAt`, `decidedAt?`, `decidedBy?`,
`approvedAt?`, `reason?`, `plusUntil?` (YYYY-MM-DD), `trybeCreatorId?`.

The grant is `entitlements.plusSources.creator { active, until? }`, written only by
`AiCoreService.setCreatorPlus()` (approve: on; revoke: removed). Payment paths cannot write it
(`setPaidPlus` excludes `creator`) and it never touches theirs. Deleting the account deletes both.

## Endpoints (all `@AsPerson`)

- `GET /creators/me`, `POST /creators/me` (409 `ALREADY_APPLIED`, 400 `HANDLE_NEEDED`).
- `GET /creators/admin`; `POST /creators/admin/:userId/approve { plusUntil? }` (400 `UNTIL_PAST`);
  `POST …/decline { reason? }`; `POST …/revoke { reason? }`; `PUT …/trybe { trybeCreatorId | null }`;
  `GET …/trybe` (figures); `GET /creators/admin/trybe-creators`. Wrong state: 409 `WRONG_STATUS`;
  no application: 404 `NO_APPLICATION`.

## Privacy

The privacy policy names the application (name, handles, Trybe name, our answer), who sees it (the
administrator), and that for creators we read their Trybe figures to see the commission, not stored.
`LEGAL_VERSION` 2026-12-29.

## Tests

- Domain: a creator grant is Plus, ends after `plusUntil`, sits beside a payment's grant.
- `creator-grant.spec.ts`: through `AiCoreService`, revoking ends it, payments unaffected both ways.
- `creators.module.spec.ts`: developer only; pending → approved/declined, approved → revoked; one
  application per account; notifications; Trybe linking and unavailable reasons.
- `trybe-brand.spec.ts`: error mapping, the key only in the header and never logged, caching,
  pagination, ad-platform figures left out, date ranges.
- Integration `creators.integration.ts`: apply → approve → Plus on → revoke → Plus off; decline
  (applied without a Trybe name).
- Screen `25-creators.spec.ts`: signed-out explanation, the form, the waiting status.

## Not built

Fallbacks for creators who refuse Trybe (free Plus only, or paying them directly) (LP-294).

Sign-ups and paying subscribers attributed per creator (the board task mentions them): our stored
visitor ID does not say which creator it came from, so this would need Trybe's per-creator data
(its conversions are shown) or storing the `trybe` link id at sign-up, a separate privacy decision.
