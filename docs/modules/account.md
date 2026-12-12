# Account: leaving and taking your data

Spec 038. `apps/api/src/account`, web `app/settings/data` and `components/account-data.tsx`.

## What it does

- **Export**: `GET /account/export` → `AccountExport` (`libs/shared/types/src/lib/account.ts`):
  the account, `data` (one list per collection, records as stored), `files` (signed links to the
  account's photos and videos, about an hour) and `notes`. `no-store`. 6 an hour.
- **Delete**: `POST /account/delete {password}` or `{confirmEmail}` (accounts with no password).
  Immediate and final. 5 attempts an hour. Codes: `WRONG_PASSWORD`, `CONFIRM_EMAIL`,
  `DEVELOPER_ACCOUNT`, `FILES_NOT_DELETED` (503: nothing was deleted, try again).

No collection of its own. It stores nothing.

## The plan

`account-plan.ts` lists **every** collection the API declares with one of three rules:

| Rule | Meaning |
|---|---|
| `owned` | Rows found by `userId` (or `field`). Deleted with the account; exported unless `export: false` (sessions, tokens, caches). |
| `custom` | Handled by name in `AccountService`: the account itself, and rows shared between people. |
| `kept` | Holds no person, with the reason written beside it. |

`account-plan.spec.ts` reads the API source for `collection: '…'` and fails when a collection is
missing from the plan or the plan names one that is gone. **A new collection must be added to the
plan in the same change.**

## Deleting, in order

1. **Files.** Every storage key found in the account's rows of `FILE_COLLECTIONS`
   (`storageKeysIn()`, pure, in `libs/shared/domain`). If one cannot be deleted, stop with
   `FILES_NOT_DELETED` before touching the database: a file with no record could never be found.
2. **Credentials**: sessions, assistant credentials, Shortcut tokens, push devices, email tokens.
   `JwtStrategy` checks the session on every request, so access ends here.
3. **What others hold of the account**: likes, comments and reports on its posts; other people's
   reposts of them; "not interested" rows about it; its place in other people's link-only posts;
   friendships and blocks; conversations it is in, with all their messages; its membership and
   frozen result in tournament groups. Copies people saved from its posts stay and lose the name
   (`Shared by a former member`).
4. **What it owns**: every `owned` collection.
5. **The account row**, last, so an interrupted deletion can be run again after signing in.

Then a security event with no account (`account_deleted`) and, when email is configured, a
message to the deleted address.

## Exporting

Owned collections marked for export, plus the account's posts, friendships and the messages it
sent. `exportRecord()` (pure) turns ids and dates into text and drops, at any depth, any field
whose name contains hash, secret, token or fingerprint, link keys and viewers, and storage
locations. At most 50,000 records per collection.

## Web

Menu → **Your data and account**. Export is two taps (Prepare, then Save): a phone lets a page
hand over a file only straight after a tap. After a deletion the device forgets the account with
`useAuth().forget()`, which also discards unsent offline changes.

## Tests

`account.service.spec.ts` runs export and deletion against an in-memory store with two accounts
and asserts that nothing naming the deleted account is left anywhere and the other account is
whole. `libs/shared/domain/src/lib/account.spec.ts` covers the two pure helpers.

## Agreement at sign-up

`users.agreedAt` and `agreedVersion` (`LEGAL_VERSION`, in shared types) record that the person
agreed to the terms, privacy policy and community rules and to their health information being
stored. Set by `POST /auth/register {agreed: true}` (the web app always sends it, from a required
tick) and for accounts made with Google or Apple. Absent on accounts made before 2026-11-22.

**16 or older** (owner, 2026-12-08: it was briefly 18; the field names `adult`, `adultConfirmedAt`
and the code `ADULT_REQUIRED` are from then and mean "confirmed the minimum age"). `POST
/auth/register` refuses a sign-up without
`adult: true` (400 `ADULT_REQUIRED`); the form has a second required tick, which also gates the
Google and Apple buttons. A new account from Google or Apple, from either page, is never made
silently: it stops at "Create your account" (`needs_invite`, now with `inviteRequired`), where
`POST /auth/google/complete-signup` needs both ticks (`agreed`, `adult`; 400
`AGREEMENT_REQUIRED`) and the invite code only when the server sets one. `users.adultConfirmedAt`
records it (absent on accounts made before the tick). The three documents are `apps/web/src/app/terms`,
`privacy` and `rules`, public routes rendered without the portal.

## Creator attribution at sign-up (LP-287, spec 062)

`users.attribution = { trybeVid, at }`: the Trybe visitor ID the browser sent with the sign-up
(`trybeVid` on `POST /auth/register`, kept on the `signup_codes` row until the code is used, and on
`/auth/register/confirm` and `/auth/google/complete-signup`). The web sends it only with marketing
consent (spec 061). The API keeps it only when `cleanTrybeVid()` accepts it (8–100 plain
characters) and drops anything else without refusing the sign-up; it is set when the account is
made and never later, so an existing account is never re-attributed. `select: false` and removed
by `User.toJSON`: it is in no response and not in the export. It goes with the user row on
deletion; `trybe_orders` (the payments waiting to be reported to Trybe) is owned machinery in
`ACCOUNT_PLAN`, deleted and not exported, and so is `code_payments` (LP-341: the Plus payments of an
account with a link code and no visitor ID, kept for the creator's bonus). What it is used for: `docs/modules/billing.md`
("Creator attribution: Trybe").

**LP-331: the link click.** `users.attribution` may also hold `trybeCode` (the `?trybe=<code>` of the
creator link, one approved video) and `clickedAt` (when it was opened), and (LP-355) `via: 'bio'`
when that click came through the creator's bio link (`trybeVia` beside the other two everywhere
they travel: the sign-up forms, `signup_codes`, `oauth_flows`, `trybeVia` on Google's and Apple's
start; `cleanTrybeClick()` keeps only `bio`), sent as `trybeCode` and
`trybeClickedAt` on the same three routes: from the page's own address with or without consent
(LP-341; through Google and Apple the click rides in `oauth_flows`, `trybeCode` / `trybeClickedAt`
on the start and result rows, and the later of it and the one sent to `complete-signup` is kept),
or kept on the device under marketing consent. `cleanTrybeClick()` keeps a code
of 4–32 plain characters (Trybe's are 8) and clamps the time to at most a year before the account
and never after it (an unreadable time is the account's creation); anything else is dropped,
never a refusal. The web keeps the last `/join?trybe=` click on the device (`lp.trybe.click`) until
sign-up, and the API keeps the later of the click sent with the form and the one sent with the
code. Either part may be on the account without the other. Same rules: set at creation only,
never in a response or the export, deleted with the account. Used for creators' Manual Bonuses:
`docs/modules/creators.md`.

**LP-333: later clicks.** The one part that changes after creation: `users.attribution.clicks`, the
creator links a signed-in person opened since (`POST /creators/click`, marketing consent only), as at
most 20 spans `{ code, from, to }`, none over 400 days old. Set on any person's account (a page records
nothing), with or without the sign-up fields; `at` is then absent. Same rules otherwise: never in a
response or the export, deleted with the account. See `docs/modules/creators.md` ("Later clicks").
