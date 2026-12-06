# Feature Specification: Coach credits — Head coach, Assistant coach and top-ups

**Feature Branch**: `claude/eloquent-fermat-cz2s4d` (main)

**Created**: 2026-12-06

**Status**: Draft (owner decisions 2026-12-06; numbers open until measured)

**Input**: Owner, 2026-12-06: the coach's allowance runs out after about 100 messages a month,
which is not a coach. Two coaches (Head coach and Assistant coach) shown as two people in the
chat, a credit balance with a bar, monthly credits that reset and bought credits that last 12
months, top-ups for people on Plus, and the cost work that makes all of it affordable.

## Why

Plus sells the AI coach. Today the allowance people see counts every token the coach reads, so a
heavy user is stopped at roughly 100 messages a month, while what an answer costs us varies 20×
between the strong and the light model and is mostly re-reading the same context. People should
get a coach they can talk to every day; the business should know what each answer costs, keep
Plus the better deal, and let those who want more pay for more.

## User Scenarios & Testing *(mandatory)*

### User Story 1 — Talk to the coach far more for the same money (Priority: P1)

A Plus subscriber chats with the coach every day: questions about their day, logging by
description, a plan now and then. They are not stopped after a few dozen messages.

**Why this priority**: it is what Plus is bought for, and the cost work (fewer repeated reads,
fewer lookups) is what makes every other story affordable.

**Independent Test**: with the same conversations as today, the cost of an answer drops by at
least half and the number of lookups per answer is bounded; a month of daily use fits in Plus.

**Acceptance Scenarios**:

1. **Given** a conversation with several earlier messages, **When** the coach answers with two or
   more lookups, **Then** what it re-reads between steps is charged at the reduced repeat rate,
   not in full each time.
2. **Given** a request for a training plan with eight exercises, **When** the coach builds it,
   **Then** it finds the exercises in one lookup, not one per exercise.
3. **Given** any answer, **When** it would make more lookups than the cap, **Then** it answers
   with what it has and says what it could not check.

---

### User Story 2 — Two coaches: Head coach and Assistant coach (Priority: P1)

Each answer in the chat is labelled **Head coach** or **Assistant coach**. The head coach (the
stronger model) answers by default while credits last; when they are gone the assistant (the
lighter model) takes over by itself. Each coach knows which one it is and says so when it matters
— for example, if someone is unhappy with an answer, the assistant can explain that it is the
lighter coach, when the head coach is back, and that more credits can be bought.

**Why this priority**: it makes a running-out allowance feel like a hand-over, not a failure, and
it is the vocabulary every later story uses.

**Independent Test**: with credits left, answers say Head coach; with none left, Assistant coach,
and asking the assistant "who are you?" gets a truthful answer naming its role, never a model.

**Acceptance Scenarios**:

1. **Given** credits are left and no coach is picked, **When** the person writes, **Then** the
   answer is labelled Head coach.
2. **Given** the head coach is out of credits, **When** the person writes, **Then** the assistant
   answers, labelled Assistant coach, without an error.
3. **Given** the person asks why the answer was weak, **When** the assistant answers, **Then** it
   says it is the assistant coach, when the head coach is back (the reset date), and that more
   credits can be bought — never a model name, a price in tokens or our cost.

---

### User Story 3 — Choose who answers: the picker and @mentions (Priority: P2)

The coach's name in the chat header opens a picker: Head coach · Assistant coach. The choice
stays until changed. Writing **@assistant** or **@head** in a message picks the coach for that
message only. The assistant uses credits far more slowly than the head coach, so picking it saves
credits for bigger questions. When the head coach is out of credits it shows as **resting until
<reset date>**; @head then gets a short reply from the assistant saying so, with **Get more
credits**.

**Why this priority**: valuable control for heavy users, but the automatic default (story 2)
already works without it.

**Independent Test**: pick Assistant, write three messages — all labelled Assistant and the
credits fall by a fraction of what three head-coach answers would use; write "@head …" — that one
answer is the head coach's.

**Acceptance Scenarios**:

1. **Given** Assistant is picked, **When** the person writes "@head what should I eat tonight?",
   **Then** that answer is the head coach's and the picker stays on Assistant.
2. **Given** the head coach is resting, **When** the person writes "@head …", **Then** the assistant
   replies briefly that the head coach is resting until the reset date, offers Get more credits,
   and still answers the question itself.
3. **Given** the head coach is resting, **When** the person opens the picker, **Then** Head coach
   shows "resting until <date>" and cannot be picked; Get more credits is there.

---

### User Story 4 — Credits and the bar (Priority: P2)

Menu → AI this month shows **one bar** for credits with the number left: this month's Plus
credits first (they reset on the 1st), then bought credits (they last 12 months from purchase).
Under it, a smaller line for the assistant's own monthly reserve as a percentage. Every answer uses
credits according to what it cost — a long plan more than a short reply, the assistant much less
than the head coach.

**Why this priority**: people need to see where they stand before they can choose to buy more.

**Independent Test**: after a few answers the number falls by different amounts for short and
long answers, and by much less for assistant answers; after a top-up the bar shows the bought part
beside the monthly part.

**Acceptance Scenarios**:

1. **Given** month credits and bought credits, **When** answers use credits, **Then** month credits
   are used first and bought credits only after them.
2. **Given** the 1st of the month, **When** the page is opened, **Then** month credits are full
   again and bought credits are unchanged.
3. **Given** bought credits older than 12 months, **When** the page is opened, **Then** they are
   gone and the page said beforehand when they would expire.

---

### User Story 5 — The wall, and buying more (Priority: P2)

When credits are gone and the assistant's reserve is used, the chat shows a wall instead of the
message box: **"Your coach is resting until <date>"** with **Get more credits**. On the web and in
the iPhone app, a person on Plus can buy a credit top-up; credits arrive as soon as the payment
provider confirms it. Not offered to Free accounts, and not in the Android app (it cannot sell).

**Why this priority**: it turns running out into an option, and it is revenue beyond Plus.

**Independent Test**: exhaust credits and the reserve on a test account; the wall shows; buy a
top-up (sandbox); the wall goes and the bar shows the bought credits.

**Acceptance Scenarios**:

1. **Given** no credits and the reserve used, **When** the chat opens, **Then** the wall shows the
   reset date and Get more credits; nothing can be sent.
2. **Given** a Plus person on the web, **When** they buy a top-up, **Then** credits appear only
   after the provider's verified confirmation, never from the return to the page.
3. **Given** the same purchase confirmed twice, **When** both confirmations arrive, **Then** credits
   are added once.
4. **Given** a refunded top-up, **When** the refund is confirmed, **Then** its unused credits are
   removed.
5. **Given** a Free account or the Android app, **When** the person looks for top-ups, **Then**
   none is offered.

### Edge Cases

- An answer that starts with credits left and would end below zero is finished; the balance may
  dip slightly below zero and the next answer goes to the assistant.
- The head coach's model and the assistant's model are the same (an admin setting): the two
  labels still work; credits are used at that model's rate.
- A person leaves Plus with bought credits: the coach is Free-tier again; bought credits stay
  until expiry and work again if they return to Plus within the 12 months.
- Plus month credits never carry over; a mid-month start gets the full month's credits.
- A provider is off or past its monthly cap: the existing fallback rules still apply; the label
  shows the coach that actually answered.
- @mentions inside quoted text or a pasted message only count at the very start of the message.
- Deleting the account removes credits and purchase links like any other owned row; bought,
  unused credits are not refunded by deletion (the terms say so).
- The weekly look-back and summaries use credits like any head-coach answer.

## Requirements *(mandatory)*

### Functional Requirements

**Cost**

- **FR-001**: The coach MUST charge repeat reading of the conversation and of each lookup step at
  the provider's reduced repeat rate where the provider offers one.
- **FR-002**: The coach MUST find several exercises (or foods) in one lookup and MUST stop at a
  fixed number of lookups per answer, answering with what it has.
- **FR-003**: The system MUST record each answer's real cost per coach and use it for credits;
  token counts MUST no longer decide any limit people see.

**Coaches**

- **FR-004**: Every coach answer MUST be labelled Head coach or Assistant coach, matching the
  model that actually answered.
- **FR-005**: Each coach MUST be told its role and, for the assistant, whether the head coach is
  resting and until when, and that more credits can be bought; neither may name a model, tokens or
  costs.
- **FR-006**: The head coach MUST answer by default while credits remain; otherwise the assistant.
- **FR-007**: People MUST be able to pick the coach in the chat header (kept until changed) and for
  one message with @head or @assistant at the start of the message.
- **FR-008**: @head while the head coach is resting MUST get the assistant's short note (resting
  until <date>, Get more credits) followed by its own answer.

**Credits**

- **FR-009**: Credits MUST be one balance used by both coaches, each answer using credits in
  proportion to its real cost; the assistant's answers MUST use correspondingly fewer.
- **FR-009a**: The balance MUST NOT be stored and decremented: it is derived on every read from
  what was granted (the month's credits, bought lots) and the real recorded cost of the answers
  (owner, 2026-12-06: "we show it based on our real usage"; constitution principle 3).
- **FR-010**: Plus MUST refill a monthly credit amount on the 1st (no carry-over); bought credits
  MUST last 12 months from purchase and be used only after the month's credits, oldest first.
- **FR-011**: When credits are gone the assistant MUST keep answering from its own monthly reserve
  (shown as a percentage); when that is used too, the chat MUST show the wall with the reset date
  and Get more credits.
- **FR-012**: Menu → AI this month MUST show one credit bar (month part, bought part, number left,
  next expiry of bought credits) and the assistant's reserve line.

**Top-ups**

- **FR-013**: People on Plus MUST be able to buy a top-up on the web and in the iPhone app; not on
  Free, not in the Android app; the app MUST NOT point to buying on the web.
- **FR-014**: Credits MUST be granted only from the provider's verified confirmation (re-read from
  the provider), exactly once per purchase, and removed (unused part) on a confirmed refund.
- **FR-015**: A top-up MUST buy fewer credits per currency unit than Plus includes, so Plus stays
  the better deal.

**Legal and docs**

- **FR-016**: Terms section 7, the pricing page and the purchase screens MUST state what credits
  are, that monthly credits reset, that bought credits last 12 months, refunds, and the EU right of
  withdrawal for digital content supplied at once (with the buyer's consent); LEGAL_VERSION bumped.
- **FR-017**: Admin AI settings MUST set the credits per month, the assistant reserve, the
  lookup cap and the top-up packs; existing token settings are retired from what people see.

### Key Entities

- **Credit balance**: per person, derived on read (never stored): this month's credits plus the
  live bought lots, minus the credits that the recorded answer costs come to.
- **Credit lot**: a purchase — credits bought, credits left, bought at, expires at, provider and
  purchase reference (for once-only grants and refunds).
- **Coach answer cost**: per answer — which coach, its real cost, credits used, from which part.
- **Coach choice**: per person — the picked coach (head, assistant).
- **Top-up pack**: admin-set — credits, price per currency, store product ids.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: The average cost of a head-coach answer falls by at least 50% on the same
  conversations (measured before and after on the economics page).
- **SC-002**: A Plus subscriber who sends 20 coach messages a day for a month is never stopped by
  the wall (head coach and assistant together), with our AI cost per subscriber at or under the
  admin-set target.
- **SC-003**: 100% of answers carry the correct coach label; no answer names a model, tokens or
  costs.
- **SC-004**: Every confirmed top-up adds its credits exactly once within a minute of the
  provider's confirmation; every confirmed refund removes the unused part.
- **SC-005**: People can tell how many credits they have left and when they renew from one screen,
  without help.

## Assumptions

- Exact numbers (credits per Plus month, assistant reserve, top-up packs and prices, lookup cap)
  are set in admin AI settings after the cost work is measured; the spec fixes only their
  relationships (FR-009, FR-015).
- "Credits" is the unit's name; one credit's worth is defined internally from cost and never
  shown as money.
- The reset is the 1st of the month in the app's usage month, as the photo allowance today.
- The Free tier keeps its small allowance (assistant-like) and no top-ups for now.
- Android stays without purchases until a company in a supported country exists (LP-213).
- Apple's consumable in-app purchase and Paddle's one-time price are the purchase routes; both go
  through the existing verified-notification paths (RevenueCat, Paddle).
