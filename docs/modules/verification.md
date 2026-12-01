# Verification: the verified mark for a person (LP-90)

Owner, 2026-12-01. A person on Plus can ask for the verified mark: it tells others the account
really is who it says. The owner reviews each request by hand. **No identity document is asked
for or stored** (links only; an AI pre-check may come later if requests become many). Pages are
not part of this: they keep the owner's "official" mark, and what a page pays for is undecided.

`apps/api/src/verification/verification.module.ts`, web `/settings/verification` (Menu →
Verification) and the request list at the top of Menu → People.

## Data

`verification_requests` (owned by `userId`, one row per person: the latest request):

| Field | |
|---|---|
| `name` | The name the person is known by: what the mark vouches for |
| `links` | 1 to 3 `https` links that name the account or link back to it |
| `note` | Optional, for the reviewer |
| `status` | `pending` · `approved` · `declined` |
| `reason` | Why it was declined; the person reads it |
| `requestedAt`, `decidedAt` | |

The approval itself is `social_profiles.verified`, set only by `VerificationService` through
`SocialService.setVerified()`. It is a fact (the owner approved this name), not what is shown.

## What is shown is derived

`SocialService.identity()` adds `verified: true` for a profile that is approved **and** whose
person is on Plus today (`AiCoreService.tierOf`). So Plus ending hides the mark and Plus coming
back shows it again, with nothing written. Changing the display name removes the approval
(`SocialService.update()`): the mark vouched for the old name. The person then sees `lapsed`
(the row says approved, the profile does not) and can ask again.

The mark is on `identity()`, so it reaches every place that names someone that way: the profile
header and post authors show it (`VerifiedMark`). The signed-out portal
(`GET /public/portals/:username`) does not carry it: that route's fields are fixed.

## API

| | |
|---|---|
| `GET /verification` | `MyVerification`: `status` (`none`, `pending`, `approved`, `declined`, `lapsed`), `plus`, and the request |
| `POST /verification` | `{name, links[], note?}`. 403 `PLUS_NEEDED`; 409 `ALREADY_ASKED` while pending or approved |
| `DELETE /verification` | Withdraw a request or give the mark up: the row and the approval both go |
| `GET /verification/admin` | Developer: requests waiting, oldest first, with the profile's name and username |
| `PUT /verification/admin/:userId` | Developer: `{approve, reason?}`. 404 `NO_REQUEST` when nothing is waiting |
| `DELETE /verification/admin/:userId` | Developer: take an approved mark back |

All `@AsPerson()`: a page has no request. Nobody is notified of a decision yet; the person sees
it on the screen.

## Tests

`verification.module.spec.ts`: Plus needed, one request at a time, only the owner reviews,
approve and decline, asking again, lapsed after a rename, revoke and withdraw.
