# Challenges (spec 057, slice 2)

Races among friends in a group chat ([messages](messages.md), "Group chats"). Design, formats
still to come and open questions: [specs/057-groups-challenges](../../specs/057-groups-challenges/spec.md).
Behind the **`groups`** feature switch; closed to pages (a page never takes part).

## Collection

**`challenges`** (`apps/api/src/challenges/challenges.module.ts`): `groupId` (the group
conversation), `createdBy`, `title`, `metric`, `startDay`, `endDay`, `days`, `participants
[{userId, joinedAt}]`. Nothing derived is stored: scores are worked out on read (principle III).
Deleting a group deletes its challenges (`registerChallenges().groupGone`); deleting an account
takes it out of every challenge and its name off the ones it started (`ACCOUNT_PLAN`).

## Metrics (each against the person's own targets)

`libs/shared/domain/src/lib/challenges.ts`, pure, `today` an argument, unit-tested:

| Metric | A day counts when | Read |
|---|---|---|
| `protein` | protein eaten ≥ that day's protein target | `NutritionService.challengeDays` |
| `onTarget` | calories within ±10% of that day's target (`isOnTarget`, as the badge) | same |
| `logging` | 3 meals or 1,200 kcal logged (`LOGGING_DAY`) | same |
| `workouts` | each finished workout is a point | `TrainingPortalService.workoutsPerDay` |

Targets include followed plans' rules, as the badges work them out; no target, no protein or
on-target day. Today is `open` until it is reached, never a miss. Standings rank by total; equal
totals share a place.

## Routes (`/api/challenges`)

| Route | Notes |
|---|---|
| `POST /challenges {groupId, metric, days, startDay, title?}` | A member starts one (today or within 14 days); they are in it; its **invite card** goes into the chat |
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

Members see each participant's name, a tick per day and a total. Never an amount, a target, a
meal or a workout's contents (the integration test checks the response holds none). Joining says
exactly what it reads; leaving takes you out; blocks hide people from each other's standings.
