# Creators: the creator program (LP-279, spec 063)

`apps/api/src/creators/` (`CreatorsModule`), web `/creators` (public) and `/settings/creators`
(Menu → People and content → Creators, developer only). Spec:
[specs/063-creator-program](../../specs/063-creator-program/spec.md).

## What it does

1. A person reads `/creators` and, signed in, applies once: name, handles (Instagram, TikTok,
   YouTube; at least one, a leading `@` dropped), the name or email they use on Trybe (optional
   since LP-294: someone not on Trybe yet applies without it; blank is not stored), a note.
   Applying grants nothing. The page's step 2 links to our program on Trybe:
   `NEXT_PUBLIC_TRYBE_PROGRAM_URL` (public, web build time; `TRYBE.programUrl` in
   `apps/web/src/lib/trybe.ts`), which defaults to our program's invite link
   (https://jointrybe.com/auth/program-invite/cmxegj61g00050wlh5g67rmmo, "LifePortal Creators"). Payouts are always through Trybe.
2. The developer approves, declines or later revokes. **Approve** writes the `creator` Plus source
   through `AiCoreService.setCreatorPlus()` (`docs/modules/billing.md`, "Creator Plus"): no end date
   unless one is chosen (`plusUntil`). **Revoke** removes it. Transitions are strict: pending →
   approved or declined; approved → revoked. Anything else is 409 `WRONG_STATUS`.
3. The person is told with the personal notification `creatorProgram` (`remind()`, targetId the
   decision; opens Menu → AI this month on approval, `/creators` otherwise). The lock-screen text
   never carries the reason; `/creators` shows it.
4. The developer links an approved (or revoked) creator to their Trybe creator, picked from
   Trybe's list, and sees Trybe's figures.

## Collection

`creator_applications` (owned; deleted and exported with the account): `userId` (unique),
`name`, `handles`, `trybeName?` (absent when not given; the admin shows "not given"), `note?`, `status`, `appliedAt`, `decidedAt?`, `decidedBy?`,
`approvedAt?` (creator Plus began), `reason?`, `plusUntil?` (YYYY-MM-DD), `trybeCreatorId?`.
The grant itself is in `entitlements` (owned too), so deleting the account removes both.

## Trybe's Brand API (`trybe-brand.ts`)

Read-only, `https://api.jointrybe.com/v1`, `Authorization: Bearer` with `TRYBE_BRAND_API_KEY`
(`AppConfig.trybeBrandApiKey`): added per request, never stored, logged or sent to the browser;
logs carry the path and status only.

- `GET /creators` (every page, up to 500): id, name, avatar (shown from Trybe's CDN, never stored;
  the CSP's `img-src` does not list that host yet, so the picker shows an empty circle until it is
  added).
- `GET /creator-performance?creator_id&start_date&end_date`: `trybeRanges(today, joinedAt)` gives
  the last 30 complete UTC days and, from the creator's `joined_at`, since joining (at most 365
  days), both ending yesterday. `trybeFigures()` keeps `earnings_cents` (includes amounts not yet
  final), `trybe_conversions`, `trybe_gmv_cents`, `new_submissions` and `last_submission_at`. The
  ad-platform figures are dropped: never added to Trybe GMV.
- Errors map to `TrybeUnavailable`: no key `key_missing`, 401 `invalid_key`, 403 `not_enabled`,
  404 or not in the answer `not_found`, 429 `rate_limited`, anything else `error`; unlinked
  `not_linked`. The page shows `TRYBE_UNAVAILABLE_TEXT` and keeps working.
- Cache: five minutes per URL for an answer, a minute for a refusal, 30 s for a failure.

## Trybe's attribution rules and Manual Bonuses (support, 2026-12-11)

What Trybe support confirmed, and what LP-331 builds on:

- **The 7-day window.** Trybe credits a payment to a creator only if it happens within 7 days of
  that customer's last click on the creator's link. It is the same for every brand and cannot be
  extended for one program.
- **Renewals.** Each subscription renewal is a new order under the same rule, so it is not credited
  unless the customer clicked the link again in the 7 days before. Our first real payment comes
  on day 8, after the 7-day free trial, so it usually is not credited either.
- **Manual Bonus.** The approved way to pay for what Trybe does not credit: we calculate it from our
  own tracking (the visitor-ID match on day 8, or a later renewal) and send it in Trybe: Creators →
  Programs → Manage → the program → ⋯ next to the creator → Send Bonus. It pays out through Stripe
  like any other earning, with a 1.5% platform fee on the creator's earnings and no limit on how
  often. We assume there is no API for it until Trybe says otherwise.
- **Nothing outside Trybe.** Paying a creator found on Trybe directly, for anything, is not
  allowed; all compensation, including sales we track ourselves, goes through Trybe.
- **`?trybe=<id>` is per submission, not per creator.** Each approved video has its own 8-character
  code, so one creator can have several. The Brand API's List submissions (or Get a submission)
  returns `trybe_id` with the `creator` object (`creator.id`, `creator.name`); there is no lookup
  from the code alone, so the trybe_id → creator map is built by paging through List submissions.

## Endpoints

See the spec. All `@AsPerson` (a page is not a creator); everything under `admin` calls
`requireDeveloper` first.
