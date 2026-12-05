# Challenges (spec 057, slices 2 and 3)

Races among friends in a group chat ([messages](messages.md), "Group chats"). Design, formats
still to come and open questions: [specs/057-groups-challenges](../../specs/057-groups-challenges/spec.md).
Behind the **`groups`** feature switch; closed to pages (a page never takes part).

## Collection

**`challenges`** (`apps/api/src/challenges/challenges.module.ts`): `groupId` (the group
conversation, or a direct chat with `duel: true`), `createdBy`, `title`, `metric`, `rules?`,
`format?` (absent = race), `target?` (team goal), `startDay`, `endDay`, `days`, `participants
[{userId, joinedAt}]`. Nothing derived is stored: scores are worked out on read (principle III).
Deleting a group deletes its challenges (`registerChallenges().groupGone`); deleting an account
takes it out of every challenge and its name off the ones it started (`ACCOUNT_PLAN`).

## Metrics (each against the person's own targets)

`libs/shared/domain/src/lib/challenges.ts`, pure, `today` an argument, unit-tested:

| Metric | A day counts when | Read |
|---|---|---|
| `protein` | protein eaten ≥ that day's protein target, or `rules.proteinG` when the creator set one | `NutritionService.challengeDays` |
| `deficit` | a logged day (`LOGGING_DAY`) with calories ≤ maintenance − `deficitKcal` and ≥ `floorKcal` (never under 1,200) | same (`maintenanceKcal`) |
| `surplus` | a logged day with calories between maintenance + `surplusMinKcal` and + `surplusMaxKcal` | same |
| `onTarget` | calories within ±10% of that day's target (`isOnTarget`, as the badge) | same |
| `logging` | 3 meals or 1,200 kcal logged (`LOGGING_DAY`) | same |
| `workouts` | each finished workout is a point | `TrainingPortalService.workoutsPerDay` |

**Rules** (`ChallengeRules`, owner 2026-12-04): what a correct day is, decided by whoever starts
the challenge within `CHALLENGE_RULE_LIMITS`, checked by `challengeRules()` (the same function
on the web and the API), stored with the defaults filled in and shown on every card through
`challengeRuleText()`. Protein grams 30–300 (unset = each person's own target); deficit 200–1,000
kcal (default 300); floor 1,200–4,000 kcal (default 1,200: a creator may raise it, never lower
it, and `dayPoints` enforces 1,200 even if a stored rule said less, so a deficit challenge never
rewards eating too little); surplus 100–1,500 kcal with at least 100 between its ends (default
200–700). **Maintenance** is the app's TDEE estimate for that day (`nutritionTargets().tdee`,
from the profile and the latest weigh-in up to that day), not a plan's target: a plan changes
the goal, not the body. Without a profile there is no maintenance and no deficit or surplus day;
the join line says it is worked out from the profile.

## Formats (slice 3)

`CHALLENGE_FORMATS`, scored by `challengeStandings(..., format)`:

- **Race** (and a duel): most points; equal totals share a place.
- **Survival**: the first missed day (a closed day without a point) puts you out: `out` is that
  day's number, later days neither count nor show. Those still in rank first, then those who
  lasted longest. `needsNudge()`: still in, today still open.
- **Team goal**: everyone's points together against `target` (1–5,000, required):
  `ChallengeView.team {total, target, reached}`.

Once over (`status: finished`), `ChallengeView.outcome {finishers, winners}` from
`challengeOutcome()`: race winners are first place with points; survival winners are those still
in (else the last out), and only they finished; a team goal makes everyone a winner if reached.
`today` is the reader's day, so after the end every day reads closed.

## Moments (slice 3)

`ChallengesService.moments(now)`, hourly (`@Cron`, off with `DISABLE_SCHEDULES`), each claimed
with a conditional update first so it happens once:

- **Results**: from noon UTC the day after the end (always two days after), a `results` card
  (`resultsAt`).
- **Monday standings**: Mondays from 07:00 UTC, a `standings` card for each challenge that started
  before that day and runs through it with two or more people (`weeklyOn`).
- **Evening nudge** (survival): at 19:00 in the person's own time zone (`profile.timeZone`, else
  UTC), if `needsNudge()`, a `challengeNudge` reminder (`remind()`, personal, generic text, opens
  the chat; `nudged.<userId>` = that day).

Both cards are posted by the app (`MessagesService.postAutoChallengeCard()`: `senderId: 'app'`,
`auto: true`, no sender shown, no notification). Badges: `challengeFinisher` and
`challengeWinner` (`docs/modules/badges.md`), from `badgeDays()`.

Targets include followed plans' rules, as the badges work them out; no target, no protein or
on-target day. Today is `open` until it is reached, never a miss. Standings rank by total; equal
totals share a place.

## Routes (`/api/challenges`)

| Route | Notes |
|---|---|
| `POST /challenges {groupId, metric, days, startDay, title?, rules?, format?, target?}` | A member starts one (today or within 14 days); they are in it; its **invite card** goes into the chat |
| `GET /challenges?groupId=` | The group's, newest first |
| `GET /challenges/:id` | `ChallengeView`: standings with a tick per day and a total |
| `POST /challenges/:id/join` | Until the end of the first day (`today ≤ startDay`), else 403 |
| `DELETE /challenges/:id/join` | Leave: out of the standings |
| `POST /challenges/:id/share` | A **standings card** into the chat |

Anyone not in the group gets 404, like a missing challenge.

## In the chat

A message of `kind: 'challenge'` holds only `challengeId` and `card: 'invite' | 'standings'`.
`MessagesService` draws it through the hook the challenges module registers, for each reader and
as it stands now (cached 15 s per reader). The challenge's day is the server's UTC day there; the
challenge page uses the reader's own day.

## Privacy

Members see each participant's name, a tick per day and a total. Never an amount, a target, a maintenance, a
meal or a workout's contents (the integration test checks the response holds none). Joining says
exactly what it reads; leaving takes you out; blocks hide people from each other's standings.
