# Spec 057: Groups and challenges (LP-39)

Status: answered by the owner (2026-12-04); slices 1 to 3 built (2026-12-05). Slice 1 (groups and group chat) is built
behind the `groups` feature switch (docs/modules/messages.md, "Group chats"): on for the developer, team and internal accounts, off
for everyone else until the owner turns it on.

## Why

People keep a habit when friends are watching. LifePortal already knows, privately, whether
someone hit their protein, logged their day, trained or kept to a plan. A challenge among friends
turns that into a game, **without anyone seeing anyone's diary**: a challenge only ever sees a
score.

Tournaments (spec 026) are strength competitions among strangers of similar rank. Groups are the
opposite: people you know, any habit, mostly fair to everyone whatever their size, goal or level.

## Principles (owner's rules, roadmap)

1. **A challenge sees a score, never the diary.** Members see ticks (hit / missed / not yet) and
   totals. Never what was eaten, a weight lifted, a body weight, a calorie target or a weigh-in.
2. **Fair across bodies.** Scores are against each person's *own* targets, plans and maintenance
   ("hit your protein", "300 kcal under your maintenance"), never "most protein" or "most kg". The
   one fixed number a creator may set is grams of protein a day, as a bar everyone reaches, never
   a race to eat the most (owner, 2026-12-04).
3. **No weight-loss races.** Nothing scores body weight or weight change. It is health
   information and a race on it rewards the wrong thing.
4. **Groups are people's own.** Friends, family, a team. A page never joins a group. Pages may
   later *host* public challenges (they never take part or post a score).
5. **Opt in, twice.** Joining a group shares nothing. Joining a *challenge* says, on the join
   card, exactly what it reads ("whether you hit your protein target each day") and nothing else.
   Leaving takes your scores out of everyone's view.
6. **Derived, never stored.** Scores are computed on read from each module's exported reads
   (principle III). Only the challenge's definition, its members and the chat's event messages
   are stored.
7. **Days are the person's days** (`dayStartHour`, the device's clock), as everywhere else.

## Groups

- **Create** from Messages: name (and an emoji), then pick friends. 2 to 100 people (owner: go
  straight to 100; *clusters* for big public challenges, brackets of about 20 by level, later).
- **Members** are accepted friends of whoever adds them (no strangers, no invite links in slice
  1). The admin chooses **open** or **closed** (owner): open, anyone adds their own friends and
  removes people (never the admin); closed, only the admin adds and removes. Only the admin
  renames. Anyone can always leave. A block between two members hides each from the other's messages and
  standings but does not remove anyone (the admin decides).
- **The group chat** is a conversation of kind `group`: the same messages as a direct chat (text,
  photos, shared posts, forwarding), the same read receipts ("Seen by 3"), typing, mute, and
  notifications ("Ana in Gym crew: ..."). It sits in the Messages inbox with the group's name.
- **System lines** in the chat (stored as event messages, because they record something that
  happened): "Ana added Beka", "Cara left", "Ana started a challenge", results.

## Challenges

A challenge is **what** is measured, **how** it is played, and **when**.

### What (metrics)

Each is a yes / no per day (or a count), against the person's own data:

| Metric | A day counts when | Reads |
|---|---|---|
| **Protein days** | protein eaten ≥ your protein target, or ≥ grams the creator set | Nutrition day totals and targets |
| **Calorie deficit** | a logged day at least N kcal under your maintenance (creator: 200–1,000, default 300) and never under the floor (creator: 1,200 or more, default 1,200) | Nutrition day totals and maintenance |
| **Calorie surplus** | a logged day between +min and +max kcal over your maintenance (creator, default +200 to +700) | same |
| **On-target days** | calories within ±10% of your target | Nutrition (`isOnTarget`, as the badge) |
| **Logging days** | at least 3 meals or 1,200 kcal logged (a real day, not one snack) | Nutrition |
| **Workouts** | a finished workout (count) | Training sessions |
| **Plan days** | the followed meal plan's day kept (its lines eaten), or a planned workout done | Meal plans, training plans |
| **Steps** | steps ≥ a goal set for the challenge (e.g. 8,000), from Apple Health / Health Connect | Health activity |
| **Records** | a new personal record (count) | Training progress |

**The type defines a correct day** (owner, 2026-12-04): whoever starts a challenge picks what a
correct day is, and its numbers within safe limits. A deficit challenge's floor exists so it
never rewards eating too little: the creator may raise it, never put it under 1,200 kcal. The
rule is written on the card, so everyone sees it before joining. Maintenance is each person's own
(the app's estimate from their profile); without one there is no deficit or surplus day.

Not in the list on purpose: body weight, calories eaten as a number, volume in kg, anything a
bigger or heavier person wins by being bigger.

### How (formats)

- **Race** (leaderboard): most days (or workouts) in the period wins. Ties share the place.
  Example: "December protein race: 31 days".
- **Streak survival**: miss a day and you are out; last one standing wins (or everyone left at the
  end). The evening reminder ("You haven't hit your protein yet today, 2 people left") is the
  game. Example: "Log every day, 21 days".
- **Team goal** (together): the group's combined count against a target. Everyone wins or nobody
  does. Example: "40 workouts together in January". The friendliest; good for families.
- **Duel**: any of the above between two friends in their direct chat, without a group (owner:
  yes; built).

### When

Start (today or a later day) and length (7, 14, 21, 30 days or to the end of the month). Joining
is open until the end of the first day; after that the leaderboard is fixed to who joined. A
challenge can be cancelled by its creator before it starts.

### Scores

`score(metric, person, day)` returns `hit | missed | open` (today, not decided yet) and, for
counts, a number. Computed on read through each module's exported read (Nutrition's day facts,
Training's finished sessions, Health's daily steps), never by reading other modules' collections.
A day closes at the person's day start; until then it is `open` and can still turn into a hit
(a meal logged at 23:00 counts). Days are frozen after a grace of 3 days, so a late edit can't
rewrite a finished week (the same idea as tournaments' grace).

## In the group chat

The chat is where a challenge lives:

1. **Challenge card** (when someone starts one): title, metric, format, dates, who joined (faces),
   **Join** (with the line saying what it reads) or **Joined ✓**.
2. **Standings card**: anyone can drop "Share standings" into the chat. It is a live card: it
   always shows the standings as they are when you look, with the time ("Day 12 of 30"). The top
   three with medals, then everyone with their ticks for the last 7 days (● hit, ○ missed, · open)
   and the total. In survival: who's still in. In team goal: the bar to the target and each
   person's share.
3. **Automatic moments** (event lines, not cards, at most one a day per challenge):
   - the start ("Protein race is on: 5 in, 30 days");
   - a weekly standings card, Monday morning;
   - "Ana took the lead", "Beka is out" (survival), "Halfway: 62% of the goal" (team);
   - the final results card with the podium, and a badge for finishing and for winning.
4. **Nudges** (personal notifications, never in the chat): the evening before a day closes, if
   your day is still `open` in a survival challenge.
5. **Your own today**: each card shows your own tick for today, so a glance says "not yet".
6. Tapping a card opens the challenge page: full standings, each day's ticks, the rules, Leave.

Sharing elsewhere (later): post the final podium to the feed as an image (like a workout share),
only with every podium member's agreement (or with others anonymised).

## Privacy and safety

- What other members see: your name and photo, your ticks and totals for challenges you joined,
  your messages. Never a target, an amount, a weight, a meal or a workout's contents.
- A member who leaves the group leaves its challenges; their scores disappear from standings
  (history keeps "1 left").
- Blocks: each disappears from the other's view; neither is removed.
- Group messages follow the messages module's rules (not end-to-end encrypted, no-store).
- Moderation: group photos go through the same check as chat photos; reports reach the
  moderation queue.
- Account deletion removes the person's memberships, messages are kept as "Deleted account" like
  direct chats, and every collection is in `ACCOUNT_PLAN`.

## Slices

1. **Groups and group chat** (this change): `groups` (name, emoji, members, admin), group
   conversations in Messages (text, photos, posts, read receipts, mute, notifications), create /
   add / remove / leave / rename, system lines. Feature switch `groups`.
2. **Challenges, race format** (built, docs/modules/challenges.md): the metrics that read Nutrition and Training (protein days,
   on-target days, logging days, workouts), the challenge card, Join, the live standings card and
   "Share standings", the challenge page, the start and final lines.
3. **Survival and team goal**, evening nudges, weekly standings, the results card, badges for
   finishing and winning (built: docs/modules/challenges.md, "Formats" and "Moments"). Event lines
   such as "Ana took the lead" are left for later.
4. **Steps and plan days**, podium share to the feed, page-hosted public challenges (pages host,
   never play), head to head.

## The owner's answers (2026-12-04)

1. Adding people: the admin chooses open (anyone adds or removes, never the admin) or closed
   (admin only). Anyone can always leave.
2. Size: 100 from the start. Clusters for big public challenges later.
3. Duels: yes.
4. A logging day is a real day: 3 meals or 1,200 kcal.
5. Badges: yes, a tiered Finisher badge and a Winner badge.
6. Types: protein (own target or set grams), calorie deficit and calorie surplus, each defining
   what a correct day is; the creator decides the deficit's floor (never under 1,200 kcal).
