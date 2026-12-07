# Feedback (LP-256)

Anyone signed in can report a problem or send an idea from anywhere, and is told so (owner,
2026-12-07: "share feedback as much as possible, especially the bad feedback").

## How people report

- **Shake the phone.** On by default, with a switch in the report sheet (`lp.shake` on the device).
  In the iPhone app it is UIKit's own shake gesture (`MainViewController.motionEnded` →
  `NativeChromePlugin` event `shake`), which asks for no permission. On Android and in browsers
  it is `devicemotion` (three sharp jolts within a second); Safari on an iPhone must ask for motion
  access from a tap, so there it starts off until the switch is turned on.
- **Menu → Report a problem**, for everyone.
- **Home says so once** (`ReportTip`, dismissed for good on the device).

The sheet is `components/bug-report.tsx`. The team (developer and team cohort) keeps reporting
straight onto the board (`POST /team/bugs`, spec 049); everyone else's report goes to the inbox.

## Collection `feedback` (owned; deleted with the account)

`userId`, `kind` (`problem` | `idea`), `text` (up to 2,000), `context` (path with ids replaced by
`:id` and no query string, viewport, theme, standalone, user agent), `createdAt`, `seenAt?`,
`taskRef?`. Nothing else from the account.

## API (`/api/feedback`, `@AsPerson`)

| Route | Who | |
| --- | --- | --- |
| `POST /feedback {kind, text, context?}` | anyone signed in | 201 `{id}`; 400 for empty text; 429 `FEEDBACK_LIMIT` after 20 in 24 hours |
| `GET /feedback[?all=1]` | developer | Newest first, unseen only unless `all`; the sender's display name |
| `GET /feedback/unseen` | developer | `{count}` |
| `POST /feedback/:id/seen {seen}` | developer | File it, or mark it new again |
| `POST /feedback/:id/task` | developer | A bug (a feature for an idea) on the board with the text and context; idempotent; marks it seen |

## Web

Menu → Report a problem (everyone); Menu → People and content → Feedback inbox (developer,
`/settings/feedback`). The privacy page says what a report holds.

## Tests

`integration/feedback.integration.ts`.
