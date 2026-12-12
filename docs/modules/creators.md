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
   decision; opens `/creators`, where the next steps are, since LP-344; on approval the text says
   "Next: join our program on Trybe"). The lock-screen text never carries the reason; `/creators`
   shows it.
4. An applicant is linked to their Trybe creator **automatically** (LP-349, below), by a pasted
   link code (LP-344), or by the developer, who picks an approved (or revoked) creator from Trybe's
   list and sees Trybe's figures.

## Onboarding checklist and linking to Trybe (LP-344, LP-349)

`components/creator-checklist.tsx`, on the `/creators` status card (pending and approved) and on
Menu → Creator while `GET /creators/me/stats` says `{ linked: false }`: a progress bar and five
steps: application sent (approved), **join our program on Trybe** (a primary button to
`TRYBE.programUrl`, "free for creators"), **submit your first video in Trybe** (it need not be
posted publicly), **we link you automatically** ("Use the same name on Trybe as in your
application, or add your Instagram or TikTok to your Trybe profile. If we can't match you within a
day, we'll link you ourselves.", with a small **Did we send you a code?** disclosure (LP-350: only a code we sent; nothing else shows one before linking) for the paste below), and
**linked** (once approved: each video's link to share, as in Menu → Creator, and "See your
results"). Steps 2–4 tick when linked: we cannot see the first two.

**What Trybe gives us** (checked against the brand data, 2026-12-12): a submission is
`{ id: "submission_<uuid>", trybe_id: <the uuid's last 8 hex characters>, creator: { id:
"creator_<uuid>", name }, status, … }`; `trybeSubmission()` reads exactly `trybe_id`,
`creator.id` and `creator.name`. A creator is `{ id, name, instagram, tiktok, … }` (the usernames
often null; `trybeCreatorOption()` reads them, never returned to a browser). A creator never sees
their `trybe_id` in Trybe's app, and the `jointrybe.com/s/<id>` page Trybe's Share or Copy button
gives carries an internal id the Brand API never returns (and needs a Trybe sign-in), so it can
never be resolved. Hence automatic linking.

### Automatic (LP-349)

`CreatorsService.autoLink()` runs when an unlinked `pending` or `approved` applicant reads
`GET /creators/me` (the `/creators` page, Menu, Menu → Creator's checklist) and once in
`approve()`. It reads the program's creators through `TrybeBrandClient.creators()` (cached five
minutes; a failure is cached too) and only while unlinked, so a page load costs a cached read at
most. `autoMatch()` (`creator-link-rules.ts`, pure, tested):

- `matchReason()`: Trybe's name equals the application's `trybeName` or `name` (`name`), or Trybe's
  `instagram` (`instagram`) or `tiktok` (`tiktok`) equals one of the applicant's handles. Equal
  after `normaliseCreatorName()` (NFKC, lower case, letters and digits only), at least 3
  characters; never fuzzy.
- Links only when **exactly one** creator matches, not counting those in the application's
  `trybeUnlinked`, and that one is not linked to another application (a taken match is never
  linked, and still counts towards "several"). None or several: nothing; the developer links by
  hand.
- Only on the **whole** list (LP-351): it asks `creators({ complete: true })`, which fails when a
  page after the first fails or there are more than 500 creators, so a same-named creator on a
  page that was not read can never be missed. Nothing is linked then; the next read tries again.
  The developer's picker keeps the partial list.
- Writes `trybeCreatorId` and `trybeSelfLink { kind: 'auto', creatorName, reason, at }`, guarded
  by "still unlinked and not unlinked from this creator". Never throws: a failure leaves it
  unlinked.

### A pasted code (LP-344, now the fallback)

`POST /creators/me/trybe { link }` (`CreatorsService.selfLink`, `@AsPerson`):

1. Only a `pending` or `approved` application (else 409 `WRONG_STATUS`), not yet linked (409
   `ALREADY_LINKED`).
2. `trybeCodeFromPaste()` reads the code itself (`cleanTrybeCode`) or a `trybe=` parameter
   anywhere in the text (`https://lifeportal.one/join?trybe=CODE`). Trybe's share page
   (`jointrybe.com/s/…`, with or without `www.` or the scheme; not a subdomain) is 400
   `TRYBE_PAGE_LINK`: "That's Trybe's page for your video; we can't read it. We'll link you
   automatically, or contact creators@lifeportal.one." Anything else is 400 `UNREADABLE_LINK`.
   Neither counts as a try. **The server never opens a pasted address.** (LP-345's lookup of
   `/s/` ids by submission id was removed in LP-349: the ids never match.)
3. A try is counted: at most `CREATOR_SELF_LINK_PER_DAY` (10) per UTC day (`linkTries`), else 429
   `TOO_MANY_TRIES`.
4. `codeCreators()` names the code's creator: Trybe failing is 503 `TRYBE_UNAVAILABLE` ("Couldn't
   reach Trybe, try again later."); an unknown code 404 `UNKNOWN_CODE` ("Trybe hasn't approved this
   video yet. Try again once it has.").
5. A Trybe creator already linked to another application is 409 `TRYBE_TAKEN` ("This Trybe creator
   is already linked to another account; contact creators@lifeportal.one").
6. Otherwise it links right away (owner, 2026-12-11): `trybeCreatorId`, and `trybeSelfLink
   { kind: 'code', creatorName, code, reason?, at }`, `reason` when `matchReason()` also holds (a
   hint).

### What the developer sees

Pending creators may be linked: their numbers still wait for approval (`/creators/me/stats` is
approved-only). Menu → Creators shows on the row "Linked automatically on <date>: Trybe creator
<name>" or "Linked by the creator with code … on <date>: …", with "name matches", "Instagram
matches", "TikTok matches" or "name differs from the application", and **Unlink**
(`PUT /creators/admin/:userId/trybe { trybeCreatorId: null }`, any status): it clears
`trybeSelfLink` and adds the creator to `trybeUnlinked`, so the automatic match never links it
again (a pasted code still can; no blocklist). The developer's own link (approved or revoked only)
replaces any other and clears `trybeSelfLink`; it is not checked for another application holding
the same creator. Why no confirmation: `docs/DECISIONS.md`.

No page-assistant tool, like LP-343: a page is never a creator.

## Collection

`creator_applications` (owned; deleted and exported with the account): `userId` (unique),
`name`, `handles`, `trybeName?` (absent when not given; the admin shows "not given"), `note?`, `status`, `appliedAt`, `decidedAt?`, `decidedBy?`,
`approvedAt?` (creator Plus began), `reason?`, `plusUntil?` (YYYY-MM-DD), `trybeCreatorId?`,
`trybeSelfLink?` (`{ kind: 'auto' | 'code', creatorName, code?, reason?, at }`, LP-344/349:
present while a link the developer did not make stands), `bioName?`, `bioNameChangedAt?`, `bioOldNames?` (`{ name, until }`, LP-355: the bio link),
`trybeUnlinked?` (Trybe creator ids the
developer unlinked, LP-349: never matched automatically again), `linkTries?` (`{ day, count }`,
LP-344: pasted-code attempts that UTC day).
`GET /creators/me` adds `trybeLink` (`none` | `linked`) for a pending or approved application;
`GET /creators/admin` adds `trybeSelfLink` (with `at` as ISO) while linked.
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

## Manual Bonuses (LP-331)

Menu → Creators → **Bonuses to send** (`apps/web/src/app/settings/creators/bonuses.tsx`), developer
only. Code: `apps/api/src/creators/creator-bonuses.ts` (service, schemas, routes) and
`creator-bonus-rules.ts` (pure, tested; "now" is an argument).

**The click.** A sign-up made on a page whose address has `?trybe=<code>` (`/join`, or any page with
`SignupForm`: `/register`, `/creators`) sends the code and the time the page was opened
(`trybeUrlClick()`, `performance.timeOrigin`) **with or without marketing consent** (LP-341): it is
read from the address at that moment and stored nowhere on the device. The emailed-code step stays
on the same page (and the `signup_codes` row keeps the code from the first request); Google and
Apple carry it in their own server-side round-trip state (`trybe` / `trybeAt` on
`/auth/google/start` and `/auth/apple/start`, kept on the `oauth_flows` start and result rows,
`flowClick()` / `signupFlowClick()` in `google-rules.ts`; not on the iPhone app's native Apple
sheet, whose pages never carry a creator link). With consent, `/join` also keeps the code on the
device (`lp.trybe.click`), so a sign-up after leaving the page still counts; of the address's click
and the stored one, the later wins. The account keeps `users.attribution.trybeCode` and `clickedAt`
(see `docs/modules/account.md`: checked by `cleanTrybeClick()`, never refused, at creation only,
never in a response). Without consent there is no visitor ID (the pixel needs consent), so Trybe
hears nothing of that account's payments: see "Accounts with a code and no visitor ID" below.

**Code → creator.** `TrybeBrandClient.codeCreators()` pages through List submissions
(`GET /submissions?limit=100&after=<cursor>`, at most 20 pages, `has_more` / `next_cursor` like
`/creators`) and maps each `trybe_id` to its `creator` (`id`, `name`). Same key, errors and five-minute
cache as the rest of the client. A first-page failure is `codesUnavailable` (nothing can be named); a
later page's failure leaves the map `codesPartial`. Codes it does not name are listed as unknown and
nothing is owed for them. **The path and paging are assumed from the docs** (the sandbox could not
reach Trybe): verify them against Trybe's "Endpoints: List submissions" page.

**The formula** (`bonusLines`), over every `trybe_orders` row (orders and refunds, any send status)
and every `code_payments` row (LP-341) of accounts with a code (`TrybeService.bonusFacts()`, the
billing module's exported read):

- An order paid within 7 × 24 h after `clickedAt` (inclusive) is **credited by Trybe**: counted, never
  owed. Never for a `code_payments` order (`notReported`): Trybe was not sent it.
- An order at or after `windowEnd(first payment)` (12 months) is not owed, like reporting.
- An order covered by a sent bonus is never listed again.
- Otherwise it is owed `round((amount − refunds so far) × rateBp / 10000)` in its own currency; 0 is
  not listed. It **waits** until 14 days after it was paid (`settled`), shown as a count, an amount and
  the first day one joins the list.
- A refund of an order a sent bonus covered is a **deduction** on that creator's line in that currency:
  `round(refund × the bonus's rateBp / 10000)`, never more in total than that bonus paid on the order,
  less what earlier bonuses already took off it. Deductions apply oldest first up to the line's gross,
  so the amount never goes below zero; the rest is `carryCents` for a later list.
- A line: `grossCents` (settled commission), `deductedCents`, `amountCents` (to send), `carryCents`,
  `waiting`. One line per creator and currency; nothing is converted.

**Accounts with a code and no visitor ID (LP-341).** Most visitors never accept the marketing
cookie, so their account has `trybeCode` but no `trybeVid`. `orderDecision` sends Trybe nothing for
it (an order needs the visitor ID), so Trybe credits none of its payments, and the creator is paid
**all** of them by Manual Bonus: the first week's too, any later click or not, inside the same 12
months from the first payment, at the commission rate, settled 14 days, refunds as above, per
currency. Billing keeps those payments for this in `code_payments` (`TrybeService.queueOrder` /
`queueRefund` decide with `codePaymentDecision()`: a real Plus payment, not the sandbox or a top-up,
in the 12 months; never sent anywhere). Each row's bonus id is `codePaymentId(provider, orderId,
refundId)`: `nv_` and 32 hex characters of a SHA-256, stable for the same charge, never a Mongo id
(so it cannot collide with a `trybe_orders` row id) and naming no provider id; `paymentIds` accepts
both (`BONUS_PAYMENT_ID_PATTERN`). The cross-check expects no Trybe credit for these
(`expectedCredits()` skips `notReported`). Payments made before LP-341 by such an account were not
kept anywhere and are not listed.

**The rate** is `creator_settings.bonusRateBp` (one row, key `main`; default
`CREATOR_BONUS_RATE_DEFAULT_BP` = 2000, 20%), changed only by the developer.

**Later clicks (LP-333).** Trybe confirmed (support, 2026-12-11) there is no order-level read of
attribution: the Orders API answers only `orderId`, `eventId`, `queuedAt`; submissions carry no
order ids; creator performance gives only totals per creator and date range. So we record the
clicks ourselves. A signed-in browser on any page with `?trybe=<code>`, with marketing consent
(`onMarketingConsent`, so never in the native apps), sends `POST /creators/click { code, clickedAt }`
once per page load (`signedInClickToReport()` in `apps/web/src/lib/trybe.ts`, called from
`TrybePixel`). `TrybeService.recordClick()` checks it with `cleanLaterClick()` (the sign-up code
rules; the time clamped to the last 24 h) and keeps it on `users.attribution.clicks`
(`select: false`, never in a response; pages record nothing) as **spans**: clicks of one code whose
7-day windows touch merge into `{ code, from, to }`, so the covered time stays exact
(`addLaterClick()`); at most 20 spans, the newest, none whose last click is over 400 days old. The
route always answers 204. Recorded for any person, with or without a sign-up code, so the
cross-check below also knows the later clicks of accounts that came before LP-331.

The formula then treats an order as **credited by Trybe** when it falls within 7 × 24 h after the
sign-up click, or after any later click (`spanCovers`), **of a code of the same creator**
(`creditedTo()`; codes map to creators through `codeCreators()`, an unmapped code only matches
itself). A later click of another creator's code does not cancel this creator's bonus: that may
underpay in the rare case the other creator was clicked last, never pay twice.

**Cross-check and hold (LP-333).** Per creator, over the days from the first listed payment to
yesterday (`crossCheckRange`, at most 365 days), `expectedCredits()` counts the orders (any account
we know a click of) paid on those days within 7 days of a known click of that creator, and sums
their gross per currency. Trybe's creator performance (`trybe_conversions`, `trybe_gmv_cents`, USD)
for the same days is beside it. `crossCheckHold()` **holds** the creator's bonus when:
- Trybe counts more conversions than expected (`why: 'conversions'`, `extraConversions`), or
- every expected payment is in USD and Trybe's GMV is more than ours by over 100 cents of rounding
  (`why: 'gmv'`, `extraGmvCents`); in other currencies GMV is shown, never compared, since Trybe
  converts and we do not, or
- Trybe's figures could not be read (`why: 'unavailable'`).

A held creator shows a warning ("Trybe credited N more payments than we expected"). Mark as sent on
a held line needs `acknowledgeMismatch: true` (the dialog's "I checked it in Trybe" box), or 409
`BONUS_HELD` and nothing is recorded; the hold is re-computed at marking, and a confirmed one is
stored as `heldWhy` on the bonus. Trybe also credits accounts we hold no click for (anyone who
came before LP-331 with only a visitor ID), so a hold is a prompt to check, not proof of a double
payment. If Trybe ships an order-level read, replace `creditedTo()`'s later-click rule and the hold
with an exact per-payment exclusion.

**Mark as sent** records a `creator_bonuses` row: `requestId` (unique; the browser's, one per dialog,
so a retry answers the same row), `creatorId`, `creatorName`, `period` (YYYY-MM), `currency`,
`amountCents`, `grossCents`, `rateBp`, `paymentIds` (the orders and the refunds folded into them;
multikey unique, so no payment is in two bonuses), `paymentCount`, `deductions` (`{ id, cents }`),
`sentAt`, `sentBy` (the developer), `heldWhy?` (LP-333). The line must still be exactly what the list showed (same
payments, same amount), or 409 `LIST_CHANGED` and nothing is recorded. A line whose refunds take all
of it (amount 0) can still be marked, which settles its payments. `ACCOUNT_PLAN`: `creator_bonuses`
and `creator_settings` are kept: they name Trybe's creator and payment rows, never an account, and
the bonus record is what stops a payment being paid twice after a customer deletes their account.

How to send: in Trybe, Creators → Programs → Manage → open the program → ⋯ next to the creator →
Send Bonus (1.5% platform fee on the creator's side), then Mark as sent here.

## Performance (LP-332)

Menu → Creators → **Performance** (`apps/web/src/app/settings/creators/performance/page.tsx`;
`?creator=<id>` opens one creator, a query and not a path segment because the native build is a
static export), developer only. Code: `apps/api/src/creators/creator-stats.ts` (service, routes) and
`creator-stats-rules.ts` (pure, tested; "now" is an argument).

**Who is listed.** Every creator Trybe's `/creators` lists, plus any creator a submission names.
Each creator's codes come from List submissions (`TrybeBrandClient.submissions()`, which
`codeCreators()` now reads too). Codes on accounts or visits Trybe does not name are summed into one
`unknown` line.

**Per code** (`funnelsByCode`), counts only:
- **Link visits**: `trybe_link_visits` summed over all days (`SiteCountsService.linkVisits()`; see
  `docs/modules/usage.md`).
- **Sign-ups**: accounts with `attribution.trybeCode` = the code, pages left out
  (`TrybeService.codeAccounts()`, billing's exported read; ids never leave the API).
- **Trials**: of those, the ones with `entitlements.trialStartedOn` (`AiCoreService.trialStartedAmong()`).
- **Paying**: of those, the ones with at least one Plus payment not refunded in full: reported to
  Trybe (`trybe_orders`, accounts with a visitor ID) or, for an account with a code and no visitor
  ID, kept in `code_payments` (LP-341); only the first 12 months of payments either way.
- **Revenue**: those payments less their refunds, gross of tax as reported, per currency, never
  converted.
- **Retention, month N** (2, 3): of the paying accounts whose month-N payment was due
  (first payment + N − 1 months) at least 3 days ago, the share that paid it: a payment not refunded
  in full at or after the due date less 3 days (`RENEWAL_GRACE_DAYS`). A yearly plan
  (`BillingService.yearlyAmong()`: the web or store subscription's interval) counts as retained.
- **Conversion** is shown on the page from the counts: sign-ups ÷ visits, trials ÷ sign-ups,
  paying ÷ sign-ups (paying people need not have had a trial, so not ÷ trials).

**Per creator**: the sum of their codes (`sumFunnels`), their bonuses (`CreatorBonusesService.totals()`:
owed now, waiting, sent, per currency) and **Trybe credited**: creator performance since they joined
(`trybeRanges`, at most 365 days; the last 30 days without a join date): earnings, conversions, GMV.

**One creator** adds Trybe's details (name, join date), their sent bonuses (`historyOf`, newest first)
and one row per submission: the code, a **video link** and **views** when Trybe gives them, and the
funnel. `trybeSubmissionInfo()` reads, only when present, a link from `post_url`, `video_url`,
`content_url`, `url`, `permalink`, `media_url`, `video.url`, `post.url` or `content.url` (`https://`
only, at most 500 characters), views from `views`, `view_count`, `views_count`, `performance.views`,
`metrics.views`, `stats.views`, `post.views` or `video.views`, and `title`, `platform`,
`submitted_at`, `status`. A submission the list gave without views or a link is looked up with Get a
submission (`GET /submissions/{id}`, bare or under `data`; at most 30 per page load, cached five
minutes). **None of these field names, nor the Get path, is confirmed** (the sandbox cannot reach
Trybe): Trybe documents `trybe_id` and `creator` only. Views show "not available" when absent.

**Privacy.** Counts and totals per code and per creator only; never a list of accounts, an id or
anything per person, and nothing about a customer goes to Trybe from here. Small counts can still be
one person: the page is the developer's alone (`requireDeveloper`, `@AsPerson`).

## The creator's own page (LP-343)

Menu → **Creator** (`apps/web/src/app/settings/creator/page.tsx`), shown only when `GET /creators/me`
says `approved` (the menu reads it for a person, never while acting as a page). Trybe's dashboard
shows a creator only what Trybe credited (payments within 7 days of a click, with the pixel), so
renewals and sign-ups without the cookie, which we pay as Manual Bonuses, are missing there; this
page shows the whole result.

`GET /creators/me/stats?today=` (`MyCreatorStatsController`, `@AsPerson`, any signed-in person):

- **Not an approved creator** (no application, pending, declined, revoked): 404 `NOT_A_CREATOR`.
- **Approved, no `trybeCreatorId` yet**: `{ linked: false }`; the page shows the onboarding
  checklist (LP-344); reading `/creators/me` there may link them automatically (LP-349), and the
  page then loads the numbers.
- **Linked**: `MyCreatorStats`, built by `CreatorStatsService.creatorView()`, the very code path the
  developer's `GET /creators/admin/performance/:creatorId` uses, for their `trybeCreatorId` only,
  then narrowed by `myCreatorStats()` (pure, tested):
  - `videos[]`: one per submission code of their Trybe creator (`ownSubmissions()`: only
    submissions Trybe lists under that creator id, the first per code), with link visits,
    sign-ups, trials, paying and a Watch link when Trybe gives one; `totals` sums them.
  - LP-345: each such video's **link to share**, `shareUrl` = `https://lifeportal.one/join?trybe=<code>`
    (`creatorShareUrl()`, shared types), shown with a Copy button and "Put this link in your bio or
    caption. Every sign-up through it counts for you." Trybe's own share link (`jointrybe.com/s/…`)
    carries no code and a creator never sees their `trybe_id`, so this is where a creator gets the
    link that counts. Their submissions Trybe
    has not given a code yet (`CreatorStatsDetail.uncoded`, theirs only) are listed after them with
    no `code`, no link and zero counts: "Trybe hasn't given this video its code yet." Trybe's
    submission id is never in the creator's answer.
  - LP-352: each video's **thumbnail** (`thumbnailUrl`) and **first spoken line** (`firstLine`), so a
    creator can tell which link is which (the code alone, `1e7a7b09`, says nothing). See
    "Thumbnails and first lines" below.
  - `bonuses`: `sent` (date, amount, currency, newest first, from `historyOf`), `owed` and
    `waiting` per currency (`CreatorBonusesService.totals()`; a held line counts as owed and is
    never called held).
  - `trybe`: what Trybe credited (creator performance since they joined on Trybe, at most 365
    days, the developer's range): earnings and conversions, USD cents.
  - `rateBp`, used in "How it works".
- A creator Trybe no longer lists still gets their bonuses (`creatorView(…, fallback)`); the
  developer's route answers 404 for it as before.

**Never in it:** revenue, retention, views, a submission's status, held reasons, payment counts or
ids, GMV, the creator's Trybe name, any account or name, or another creator's anything. Small
numbers are not rounded (owner, 2026-12-11): the creator could work them out from the money anyway.
The privacy policy says creators see these counts and amounts.

**No page-assistant tool.** This is a person's own earnings as a creator, not something a page can
do or publish (a page is never a creator, and the route is `@AsPerson`), so there is nothing for the
page assistant to act on.

## Thumbnails and first lines (LP-352)

What Trybe gives (checked against the brand data, 2026-12-12): every List submissions item has
`thumbnail_url`, a public poster frame on `https://cdn.jointrybe.com/brands/<brand>/submissions/<uuid>/thumbnail_<uuid>.jpg`
that never expires, and `created_at`. Get a submission (`GET /submissions/{submission_<uuid>}`,
`TrybeBrandClient.submission()`, cached five minutes like every read) adds
`transcript: { language, text }` and `asset: { url, expires_at }`, a signed download link valid
about 20 minutes.

- `trybeThumbnailUrl()` keeps a thumbnail only when it is `https:` on exactly `cdn.jointrybe.com`
  (no port, no credentials, at most 500 characters); that host is already in the web CSP's
  `img-src`. It is read from Trybe, never accepted from a browser, and never stored.
- `transcriptFirstLine()` reads the transcript defensively (`transcript.text`, a plain string, or
  segments `[{ text }]` under `transcript`, `transcript.segments` or `segments`), drops control
  characters and runs of spaces, takes the first sentence and cuts it at a word to 120 characters
  with an ellipsis. It is creator-written, so the web renders it as plain text (React text, quoted,
  two lines at most).
- The first line comes only from the submission itself, so `creatorView()` now also looks a
  submission up when it has no line yet (still at most 30 lookups per page load, cached).
- `asset.url` is read only by the Play route (LP-354, below); the detail lookups keep just what
  `trybeSubmissionInfo` reads (`TrybeBrandClient.infoCache`), never the raw body with the link.
- On Menu → Creator only the line, the date and code and Watch sit beside the thumbnail; the
  video's four counts and its share link go full width under that row (`CreatorVideoSummary`'s
  `below`), because beside a 64 px thumbnail a phone cut their labels to "Link vi…" (LP-353).
- Shown on Menu → Creator (`components/creator-video.tsx`: a 9:16 rounded thumbnail, the quoted
  line, platform and date, the code as small text, then Watch, counts and the share link with
  Copy) and in the first column of the developer's per-creator Performance table. Without a
  thumbnail a film icon stands in; without a line, the title or "Your video". Only the creator's
  own submissions (`ownSubmissions()`), as before.

## Playing a video (LP-354)

A Play button on each thumbnail (Menu → Creator, and the developer's per-creator Performance page)
opens a `Modal` with `<video controls playsinline>` (`VideoPlayer` in
`components/creator-video.tsx`). Each open asks the API for a new link; if the browser cannot play
it (often a `.mov`) or the API refuses, it says "This video can't play here. Watch it in Trybe."
Under that it links to the posted video ("Open the video") when Trybe gave its `videoUrl`, or
says to look for it in Trybe when it did not (LP-356).

- `GET /creators/me/videos/:code/media` (`MyCreatorVideosController`, `@AsPerson`, `no-store`):
  only an approved creator with a `trybeCreatorId` (else 404 `NOT_A_CREATOR`), and only a code
  Trybe lists under that creator (`ownSubmissions`, as their page does; else 404 `NO_VIDEO`, the
  same as a code nobody has). `GET /creators/admin/performance/:creatorId/videos/:code/media` is
  the developer's (`requireDeveloper`), for that creator's codes.
- `TrybeBrandClient.submissionMedia()` asks Get a submission **fresh** every time (`get(…,
  { fresh: true })`: neither read from nor written to the cache) and answers `{ url, expiresAt }`
  only when `trybeMediaLink()` accepts it: https, exactly `TRYBE_MEDIA_HOST`, the path under
  `TRYBE_MEDIA_PATH` (Trybe's bucket folder for our brand, checked after the URL is normalised, so
  no `..`), no port or credentials. Anything else is 404 `NO_MEDIA`; Trybe failing is 503
  `TRYBE_UNAVAILABLE`. The link is never stored, logged or cached; it lasts about 20 minutes.
- The web CSP's `media-src` adds exactly `TRYBE_MEDIA_PREFIX` (host and folder path; shared types,
  so the API and the CSP cannot drift). Why that is narrow enough: `docs/DECISIONS.md`.

## The video viewer (LP-358)

Tapping a video's thumbnail on Menu → Creator, or on the developer's per-creator Performance page,
opens `CreatorVideoViewer` (`components/creator-video-viewer.tsx`), modelled on Trybe's own
submission viewer. It is a `FolderSheet` with `layout="viewer"`: grown from the tapped thumbnail
on `<body>`, full screen on a phone (the player on top, 9:16 and fitting the height, the panel
scrolling below), a large centred panel on `desk:` (the player on the left, the panel on the
right).

- **The player** asks the media route (LP-354) for a fresh link for each video shown (keyed by the
  video, so moving on asks again), with the thumbnail as poster and a sound toggle. If the link is
  refused or the browser cannot play it, the poster stays with "This video can't play here. Watch
  it in Trybe." over it, and the panel still shows.
- **The panel**: the first line quoted (or the title), platform, date and code; link visits,
  sign-ups, trials and paying, each with its step's conversion; its share link with Copy. On the
  developer's page only (`extra`): revenue, months 2 and 3 retention, and views when Trybe gives
  them. There is no bonus owed per video: bonuses are worked out per creator and payment, not per
  code.
- **Previous and next** follow the page's list order without wrapping (`stepIndex()`): the arrows
  at the player's sides, the keyboard's left and right, or a mostly sideways swipe of 60 px or
  more on a phone (`swipeStep()`), never one starting on the video's own controls bar. The sheet
  carries `data-no-tab-swipe`, so the tabs never take it. Escape or the close button closes it.
- Screen test: `e2e/tests/26-creator-viewer.spec.ts` (Trybe's answers are stubbed in the browser,
  since the test server cannot reach Trybe), phone and desk, light and dark.

## The bio link (LP-355)

Trybe's codes are per video, so a creator has no single link for a bio. Each approved, linked
creator gets `https://lifeportal.one/c/<name>`, which always leads to their **newest approved
video's** code. Code: `apps/api/src/creators/creator-bio.ts` (`CreatorBioService`, routes, pure
rules) and the web's `apps/web/src/app/c/[name]/route.web.ts`.

- **The name** (`creator_applications.bioName`, unique, sparse index): given the first time their
  stats are read (`nameOf()`), from their LifePortal username (`defaultBioName()`: lower case,
  `[a-z0-9_]`, 3–30), else the name they applied with, else `creator`; taken or reserved, then
  `name2`…`name9`, then `name_<4 digits>` (`bioNameCandidates()`). Reserved words
  (`BIO_RESERVED`: pages, roles, ours) are never a name.
- **Changed once**: `PUT /creators/me/bio-name { name }` (approved and linked, else 404
  `NOT_A_CREATOR`): 409 `BAD_NAME` (not 3–30 of `[a-z0-9_]`), `NAME_TAKEN` (reserved, or another
  creator's current name or one they left under 90 days ago), `ALREADY_CHANGED`. The name left
  goes to `bioOldNames` `{ name, until }` and keeps redirecting for `CREATOR_BIO_OLD_NAME_DAYS`
  (90); `bioNameChangedAt` records the change.
- **The redirect**: `GET /c/<name>` on the website is a Next route handler (`route.web.ts`: the
  website only; the native build has no server and `/c/` is not one of the app's links, so it
  always opens in a browser on the website). It asks `GET /public/creators/bio/:name` and answers
  **302, `Cache-Control: no-store`** to `/join?trybe=<code>&via=bio` (campaign tags `utm_*` ride
  along), so the code is in `/join`'s address before Trybe's pixel, the visit beacon and the sign-up
  read it. An unknown or malformed name, a creator not approved or not linked, no approved video,
  or an API that does not answer in 5 s: plain `/join`, never an error page.
- **The open read** `GET /public/creators/bio/:name` (`@Public`, `@AsPerson`, `no-store`) answers
  `{ code? }` only: the code of the newest approved submission (`latestApprovedCode()`: that
  creator's, `status` approved when Trybe gives one, newest `submittedAt`) from the cached List
  submissions. A video code is public (it is in every link of that video); no account, creator id
  or name leaves it. Why a public read: `docs/DECISIONS.md`.
- **Counting**: `/join` with `via=bio` sends `via: 'bio'` in the visit beacon; `linkVisit()` adds
  one to that code's `count` and to its `bio` (so the video's own visits still include it). A
  sign-up's click keeps `via: 'bio'` (`users.attribution.via`, see `docs/modules/account.md`), and
  `TrybeService.codeAccounts()` reports it. `CreatorStatsService` builds `bioFunnels` with
  `funnelsByCode()` over bio visits and bio sign-ups only; a creator's `bio` funnel is their codes'
  sum (also part of `funnel`).
- **Menu → Creator**: a "Your bio link" card at the top (`MyCreatorStats.bioLink`: `name`, `url`,
  `canChange`, `counts`), with Copy, its own visits, sign-ups, trials and paying, and "Change name"
  (a `Modal`) while it can be changed. **Performance**: a "bio link" line under each creator in
  the list (`CreatorStatsRow.bio`) and a "Bio link" row on the creator's table (`CreatorStatsDetail
  .bio`, `bioName`).

## Endpoints

See the spec. All `@AsPerson` (a page is not a creator); everything under `admin` calls
`requireDeveloper` first.

LP-331, developer only, `@AsPerson`:

- `GET /creators/admin/bonuses?today=` → `CreatorBonusList` (`rateBp`, `creators[]` with `lines[]`
  and `trybe`, `unknownCodes`, `credited`, `codesUnavailable?`, `codesPartial?`, `history` of the 20
  latest sent). No account id in it; payments are named by their `trybe_orders` row id or their
  `code_payments` id (`nv_…`, LP-341).
- `POST /creators/admin/bonuses/sent?today=` `{ creatorId, currency, requestId, paymentIds, amountCents, acknowledgeMismatch? }`
  → `CreatorBonusSent`; 409 `LIST_CHANGED`, 409 `BONUS_HELD` (with `held`), 404 `NO_BONUS`.
- LP-332, developer only, `@AsPerson`: `GET /creators/admin/performance?today=` → `CreatorStatsList`;
  `GET /creators/admin/performance/:creatorId?today=` → `CreatorStatsDetail` (404 `NO_CREATOR`).
- LP-343, the signed-in approved creator, `@AsPerson`: `GET /creators/me/stats?today=` →
  `MyCreatorStats` (`{ linked: false }` before the Trybe link; 404 `NOT_A_CREATOR` otherwise).
- `GET /creators/me` links an unlinked pending or approved applicant automatically first (LP-349).
- LP-344, the signed-in applicant (pending or approved), `@AsPerson`: `POST /creators/me/trybe`
  `{ link }` → `MyCreatorApplication`; 400 `UNREADABLE_LINK` / `TRYBE_PAGE_LINK`, 404 `UNKNOWN_CODE`, 409
  `WRONG_STATUS` / `ALREADY_LINKED` / `TRYBE_TAKEN`, 429 `TOO_MANY_TRIES`, 503 `TRYBE_UNAVAILABLE`.
- LP-355: `PUT /creators/me/bio-name` `{ name }` → `{ name, url }` (approved, linked creator;
  404 `NOT_A_CREATOR`, 409 `BAD_NAME` / `NAME_TAKEN` / `ALREADY_CHANGED`); `GET
  /public/creators/bio/:name` (open, `no-store`) → `CreatorBioTarget` `{ code? }`.
- LP-354: `GET /creators/me/videos/:code/media` (approved, linked creator, own videos) and
  `GET /creators/admin/performance/:creatorId/videos/:code/media` (developer) → `CreatorVideoMedia`
  `{ url, expiresAt? }`, `no-store`; 404 `NOT_A_CREATOR` / `NO_VIDEO` / `NO_MEDIA`, 503
  `TRYBE_UNAVAILABLE`.
- LP-333, any signed-in person, `@AsPerson`: `POST /creators/click` `{ code, clickedAt? }` → 204,
  always (a bad code records nothing).
- `PUT /creators/admin/bonuses/rate` `{ rateBp }` (integer 0–10000).
