# Moderation: what strangers should not see

Spec 039. `apps/api/src/moderation` (the image check), `apps/api/src/posts/post-moderation.service.ts`
(holding, reports, the queue), suspension in `apps/api/src/auth`, web `app/settings/reports`.

## Holding a post

`food_posts.heldAt` set means only the author can read the post. `canReadFoodPost({held})` is the
rule, so feeds, links, reposts, messages and previews all follow it; the two direct queries
(the public preview and the For You candidates) filter on it as well. The author's own copy
carries `held: 'checking' | 'review'`; nobody else ever learns a post is held.

| `heldReason` | Set when | Ends when |
|---|---|---|
| `checking` | A post with photos becomes reachable by others and a checker is configured | The check passes (released) or flags it (`check`) |
| `check` | The automatic check flagged the photos; `checkCategories` says what | The reviewer keeps or removes it |
| `reports` | `reportsHoldPost()`: one `child_safety` report, or 3 open reports | The reviewer keeps or removes it |

Other fields: `mediaCheck: 'ok' | 'flagged'` (absent: never checked), `checkedAt` and `checkScores`
(the service's score per category, 0 to 1, kept so the rule can be tuned;
`GET /posts/moderation/checks` lists the latest 30 to the developer as numbers only), `reviewedAt` (a reviewer
kept it: reports no longer hide it, though they still reach the queue).

## The automatic check

- `IMAGE_CHECKER` is an `ImageChecker` or `null`. Configured by `IMAGE_CHECK_PROVIDER=openai` and
  `OPENAI_API_KEY` (both or neither; a partial pair refuses to boot).
- `OpenAiImageChecker` calls OpenAI's moderation endpoint (`omni-moderation-latest`), one image
  link per request. It is free of charge. It is sent a read link that works for about an hour,
  and nothing else: no account, no caption.
- **Only photos other people can reach are sent**: a post that is public, for friends, or
  link-only. A private post is checked when its audience is opened (`onVisible()`).
- A video is judged by its still image.
- `imageHoldCategories()` (pure, in `libs/shared/domain`) decides what hides a post: sexual,
  graphic violence and self-harm. Plain `violence` does not: sport and food photos trip it.
- A check that fails leaves the post held. `retryChecks()` runs every ten minutes; after thirty
  minutes a post still waiting shows in the queue.
- Profile photos: `SocialService.setAvatar()` checks before saving. Flagged → 422
  `PHOTO_REFUSED`; the service unreachable → 503 `PHOTO_CHECK_DOWN`.

## Known child-abuse images (LP-262, Microsoft PhotoDNA)

OpenAI's endpoint classifies what a picture shows; it does not recognise *known* abuse images.
Microsoft PhotoDNA Cloud Service does: it compares a photo's hash with the databases of the
NCMEC, the Canadian Centre (Cybertip.ca) and industry hash sharing (all four sources on, severity
"All", set in the PhotoDNA console).

- **Only hashes leave the server.** Microsoft requires PhotoDNA *Edge Hashes*: the server reads
  each photo once from its signed link, turns it into a ~1 KB hash with Microsoft's Edge Hash
  SDK (it cannot be turned back into the picture) and sends `[{DataRepresentation: 'PreHashV2',
  Value}]`, at most five a request, to `POST https://api.microsoftmoderator.com/photodna/v1.0/MatchHash`
  with `Ocp-Apim-Subscription-Key`. A result with `Status.Code` 3000 was checked; `IsMatch` and
  `MatchDetails.MatchFlags[]` (`Source`, `Violations`, `MatchDistance`, `AdvancedInfo` `MatchId`)
  describe a match (`readMatchHashAnswer()` in `libs/shared/domain`, tested on Microsoft's test hash).
  This is the one place the API reads a post's photo itself; it is held in memory only.
- **Config**: `PHOTODNA_KEY` and `PHOTODNA_SDK`, the folder holding the SDK's single-file
  WebAssembly build `photoDnaEdgeHashS.js`: on Render a Secret File, so `PHOTODNA_SDK=/etc/secrets`.
  The SDK is licensed: it is never committed to this public repository, and Microsoft forbids
  AI agents access to its `*.wasm`, `*.dll`, `*.so.*`, `*.nupkg` and `photoDnaEdgeHashS.js` (they
  may read its wrappers, samples and `PhotoDnaEdgeHashGenerator.md`), so only a person handles
  the file. `loadEdgeHasher()` follows Microsoft's Node sample: it runs the script in the process
  with a stub `document` (removed once it has started), waits for `pdnaHash`, decodes each photo
  to RGB(A) with sharp and sends the last hash `PhotoDnaEdgeHashV2FromImageData` returns. It runs
  only a script whose SHA-384 is a published release (`KNOWN_SDK_SHA384`, 1.05.009; a newer one
  via `PHOTODNA_SDK_SHA384`), and hashes a made-up picture first: any failure leaves matching off
  (logged) rather than holding every photo. The key alone changes nothing.
- **Order**: `CombinedImageChecker` asks PhotoDNA first. A match ends the check: the photos go to
  no one else, and `flagged` is `known-abuse-match` with the details in `known`.
- **Fail closed**: a photo that could not be read, hashed or checked (any status but 3000, or an
  answer for the wrong number of hashes) fails the check, so the post stays held and is retried.
- **A match on a post**: `heldReason: 'match'`, which no reviewer can keep (409), whose photos
  the queue never signs (`media: []`), shown first. **On a profile photo or wallpaper**: refused
  like any flagged photo (the person is told nothing more), but the file is kept, not deleted.
- **Either way** `KnownMatchesService.found()` records the evidence in `known_image_matches`
  (where, whose, Microsoft's details, the files' keys, which never leave the API), suspends the
  account with the runbook's neutral reason (everything it posted is hidden at once; a suspended
  person cannot delete), and emails the developer an urgent notice that names no post and no
  person. The queue lists open matches with Microsoft's details and **Mark reported**
  (`POST /posts/moderation/matches/:id/reported`); the report itself follows
  `docs/runbooks/csam-reporting.md`. The record is the account's (deleted with it, files
  included, never exported to the person).
- **Chat photos** (LP-268, `PHOTODNA_CHATS=on`, off until a lawyer confirms scanning private
  messages for people in the EU): `MessagesService.checkChatMedia()` matches a message's photos
  and video stills with PhotoDNA alone (`CHAT_IMAGE_MATCHER`; OpenAI's classifier never sees a
  private chat) before it is stored, so no one else can open it first. A match is refused (422
  `PHOTO_REFUSED`, as for any refused photo), its files are claimed by the match (`match:<id>`)
  so the unclaimed-upload sweep keeps them as evidence, and `found()` records it (`where:
  'message'`, with the chat's id), suspends the account and tells the reviewer. PhotoDNA not
  answering refuses the send (503 `PHOTO_CHECK_DOWN`); the app keeps the message to retry.
- **Not yet**: NCMEC's reporting API (LP-269; the ESP account was registered on 2026-12-09, API access still to request) would replace the manual report.

### What it does not catch

- Food pictures, brand logos, comments, profile text, messages, and video beyond its still.

## Reports

`POST /posts/:id/report {reason}` as before (007): it hides the post from the reporter at once.
Reasons: `nudity`, `violence`, `child_safety`, `spam`, `harassment`, `privacy`, `misleading`,
`other` (`REPORT_REASON_LABELS`). After each report `onReport()` applies `reportsHoldPost()`.
`post_reports` gained `resolution: 'removed' | 'kept'`.

## The review queue (developer only)

- `GET /posts/moderation` → `ModerationQueue`: held posts (`check`, `reports`, and `checking`
  older than 30 minutes) and posts with open reports, at most 100, held first. Each item is the
  post itself: text, signed media, author, audience, why it is there. **The reviewer may read a
  reported or held post whatever its audience**; that is a deliberate exception to "private
  means private" (DECISIONS, 2026-11-22).
- `POST /posts/moderation/:postId/keep`: unhold, set `reviewedAt`, close its reports as `kept`.
- `DELETE /posts/moderation/:postId`: erase content and files like an author's delete, close its
  reports as `removed`.
- The older `GET /posts/reports` and `DELETE /posts/reports/:id/post` still answer.
- The author gets an email when the reviewer removes their post (their own title, the date, a
  link to the rules and how to object), and a person gets one when their account is suspended.
- The developer gets an email when a post is flagged, hidden by reports, or first reported. It
  names no post and no person.

## Apparent child abuse material

Never **Remove** it (that erases the evidence): leave it held, suspend the account with a neutral
reason, preserve for 90 days and report to NCMEC and Georgia's police. The full procedure:
`docs/runbooks/csam-reporting.md`.

## Suspension (developer only)

`POST /auth/accounts/:id/suspend {reason}` and `/unsuspend`; `GET /auth/accounts/suspended` lists
them (name, date, reason) for the review page. `users.suspendedAt` and
`suspendedReason`. A suspended account: every session revoked, sign-in refused with 403
`ACCOUNT_SUSPENDED` (password and Google), refresh refused, and `AccessService.forUser()` answers
every feature off, which is what hides its posts from everyone. The developer account cannot be
suspended. Nothing is deleted; restoring brings it all back.

## Tests

`post-moderation.service.spec.ts` (holding, the check, retry, reports, the queue, keep and
remove), `image-checker.spec.ts`, the moderation cases in `libs/shared/domain/src/lib/posts.spec.ts`,
`posts.service.spec.ts` (a held post is the author's alone), `social.service.spec.ts` (profile
photos), `access.module.spec.ts` (a suspended account has nothing on).
