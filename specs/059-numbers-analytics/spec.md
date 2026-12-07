# Feature Specification: Numbers analytics — funnel, retention, subscriptions, AI cost and feature use

**Feature Branch**: `claude/eloquent-fermat-cz2s4d` (main)

**Created**: 2026-12-07

**Status**: Draft

**Input**: Owner, 2026-12-07 (LP-252; the marketing strategy doc, "Measurement"): "a full module
inside Numbers where we can see analytics for many different types of results with charts and
diagrams and everything", to judge the December marketing tests and the US launch on 1 January
2027. Today Menu → Numbers shows who used the app, visits to the public pages by page and source,
and a four-step sign-up funnel (LP-45).

## Why

Every marketing decision in the strategy comes down to one comparison: what a paying member costs
against what one brings in. Today the owner can see visits and sign-ups but not who activates,
who starts a trial, who pays, who stays, what the AI costs per payer, or which campaign brought
which result. Without that, ad money is spent blind.

## User Scenarios & Testing *(mandatory)*

### User Story 1 — The whole funnel, from a visit to a payment that lasts (Priority: P1)

The owner opens Numbers and sees one funnel for the chosen period: visits to the public pages →
sign-up page views → codes sent → accounts made → activated → trial started → paid → still paying
after 1, 2 and 3 months, with each step's count, the share that carried on from the step before,
and the same figures for the previous period beside them.

**Why this priority**: It is the one picture that says whether marketing works and where people
are lost.

**Independent Test**: With seeded accounts at each step, the funnel shows the expected counts and
shares, and changes when the period changes.

**Acceptance Scenarios**:

1. **Given** 100 accounts made in the period, 40 of them activated, 10 trials and 4 paid, **When**
   the owner opens the funnel, **Then** it shows 100 → 40 (40%) → 10 (25%) → 4 (40%).
2. **Given** the previous period had 50 accounts, **When** comparison is on, **Then** each step
   shows the change against the previous period.
3. **Given** a person paid in an earlier period and is still paying, **When** the funnel is read,
   **Then** the "still paying" steps count them in the cohort they signed up in, not twice.

---

### User Story 2 — Which campaign worked (Priority: P1)

Links in ads and posts carry a campaign tag (`utm_source`, `utm_campaign`). The owner sees
visits, sign-ups, activations, trials and payments per source group and per campaign, side by
side, to keep the ads that bring payers and stop the ones that bring only installs.

**Why this priority**: The tests in December exist to answer exactly this.

**Independent Test**: Visits and a sign-up arriving through two tagged links show under their own
campaigns; untagged ones show as "no campaign".

**Acceptance Scenarios**:

1. **Given** 30 visits from `?utm_campaign=nz-hook-a` and 3 sign-ups among them, **When** the owner
   opens Campaigns, **Then** that campaign shows 30 visits and 3 sign-ups.
2. **Given** a tag that is very long or full of odd characters, **When** it is counted, **Then** it
   is cut to a safe short form, and no more than a fixed number of distinct campaigns are kept per
   day (the rest count as "other").

---

### User Story 3 — Who stays: retention by sign-up week (Priority: P1)

The owner sees, for each week's sign-ups, the share still active 1, 7, 14 and 30 days later, as
curves and as a table, to tell a leaky product from bad traffic.

**Independent Test**: Seeded activity on known days gives the expected percentages per cohort.

**Acceptance Scenarios**:

1. **Given** 20 people signed up in a week and 5 were active on day 7, **When** retention is read,
   **Then** that week shows 25% at day 7.
2. **Given** a cohort too young to have a day-30 value, **When** it is shown, **Then** that point
   is blank, not zero.

---

### User Story 4 — Subscriptions and revenue (Priority: P2)

The owner sees trials started, trial-to-paid conversion, active Plus members by where they pay
(web, App Store), monthly vs yearly, cancellations and refunds, revenue per day and per month
(gross and an estimated net after the store's or the reseller's fee), and monthly recurring
revenue, in the display currency.

**Acceptance Scenarios**:

1. **Given** 3 members paying monthly at $11.99 and 1 yearly at $79.99, **When** MRR is shown,
   **Then** it is 3 × $11.99 + $79.99 / 12 = $42.64.
2. **Given** a refund, **When** revenue is read, **Then** that payment is taken off the day it was
   refunded and the refund is counted.

---

### User Story 5 — What the AI costs (Priority: P2)

The owner sees AI spend per day, per active member and per paying member, and coach credits used
against granted, to keep the price of Plus above its cost.

**Acceptance Scenarios**:

1. **Given** AI spend of $30 in a month with 20 paying members, **When** the AI view is read,
   **Then** it shows $1.50 per paying member.

---

### User Story 6 — What people use (Priority: P3)

The owner sees, per day and per active member: meals logged, workouts finished, coach messages,
posts, chat messages, and plans shared and copied.

**Acceptance Scenarios**:

1. **Given** 50 meals logged by 10 active members in a day, **When** feature use is read, **Then**
   it shows 50 meals and 5 per active member.

---

### User Story 7 — Read it anywhere, take the numbers out (Priority: P3)

Every view has the same period picker (7, 30, 90 days or custom dates), an optional comparison
with the previous period, and a way to download the numbers behind a chart as CSV. It reads on a
computer and on a phone, in light and dark.

**Acceptance Scenarios**:

1. **Given** a custom range of 12 days, **When** comparison is on, **Then** the previous period is
   the 12 days before it.
2. **Given** any chart, **When** the owner downloads its numbers, **Then** the file holds the
   chart's rows and nothing about any person.

### Edge Cases

- Days with no data show zero, not a gap, except where a value cannot exist yet (a young cohort).
- A person who deletes their account disappears from every count derived from accounts; daily
  counters that hold no person keep their totals.
- Pages (business accounts) are never counted as people.
- The developer's and the team's own accounts are left out of every figure, or shown separately.
- Store purchases made in the sandbox (testing) are left out of revenue.
- Money in several currencies is converted with each day's archived rate, never today's.
- A period longer than the data kept (visit counters are kept about 13 months) says so.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Numbers MUST be visible only to the developer, like the rest of Numbers.
- **FR-002**: The funnel MUST show, for the period: public page visits, sign-up page views, codes
  sent, accounts made, activated, trials started, paid, and still paying at 1, 2 and 3 months, each
  with its count and its share of the step before.
- **FR-003**: "Activated" MUST mean: logged food or a workout on 3 different days within the first
  7 days after the account was made.
- **FR-004**: Campaign tags (`utm_source`, `utm_campaign`) on the first public page of a visit MUST
  be counted per day with visits and sign-ups, in a short safe form, with a daily cap on distinct
  campaigns; untagged traffic is "no campaign".
- **FR-005**: Activation, trials and payments MUST be attributable to the channel and campaign a
  person arrived through (owner, 2026-12-07: "we need to track generally where did the users
  arrive from and what works what not: the channel, the campaign, everything"). The first-visit
  source group, `utm_source`, `utm_medium` and `utm_campaign` (short, safe forms) are kept with the
  account when it is made, never shown per person, deleted with the account, and described on the
  privacy page.
- **FR-006**: Retention MUST show, per sign-up week, the share active on day 1, 7, 14 and 30, where
  "active" is the existing definition of doing something (food, training, weight, a post, social).
- **FR-007**: Subscriptions MUST show trials started, trial-to-paid conversion, active Plus by
  where it is paid (web, App Store, Google Play when it sells), monthly vs yearly, cancellations and
  refunds, per day and per period.
- **FR-008**: Revenue MUST be shown gross and estimated net, per day and per month, and as monthly
  recurring revenue (a yearly plan counts one twelfth a month), in the display currency, converted
  with each day's archived rate.
- **FR-009**: AI cost MUST be shown per day, per active member and per paying member, with coach
  credits used against granted.
- **FR-010**: Feature use MUST show meals logged, workouts finished, coach messages, posts, chat
  messages, and plans shared and copied, per day and per active member.
- **FR-011**: Country MUST be shown where it is known from the payment (the store front or the
  billing country); it MUST never be worked out from an internet address, and visits carry none.
- **FR-012**: Every view MUST offer 7, 30 and 90 days and a custom range, comparison with the
  previous period of the same length, and a CSV download of each chart's rows.
- **FR-013**: Every figure MUST be a count or an amount: no person's name, id, history or content
  may appear in a view, a CSV or a stored counter.
- **FR-014**: Pages, the team, the developer and sandbox purchases MUST be left out.
- **FR-015**: The views MUST work on a phone and a computer, in light and dark, with colours from
  the theme.
- **FR-016**: The privacy page MUST stay true: no outside analytics, no cookies, no ad SDKs; any
  new thing kept about a person is described there first.

### Key Entities

- **Daily counter**: a day, a measure (visit, campaign visit, sign-up by campaign, feature use…),
  a bounded key and a count. Holds no person.
- **Campaign**: a source and a campaign name taken from a link's tags, in a short safe form.
- **Subscription event**: a trial start, a first payment, a renewal, a cancellation or a refund,
  with its date, where it was paid, plan and amount; read from the payment records the app
  already keeps.
- **Cohort**: the accounts made in one week, followed for 30 days.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: The owner can say, for any campaign tested, how many trials and payments it produced,
  within one minute of opening Numbers.
- **SC-002**: Every count matches a hand count over seeded data exactly (tested).
- **SC-003**: Every view opens in under 3 seconds over 90 days of data at 10,000 members.
- **SC-004**: No stored counter and no CSV contains anything that identifies a person (tested).
- **SC-005**: The views read correctly at phone width and on a desktop, in light and dark.

## Assumptions

- Fees for the estimated net: the App Store 15% (Small Business Program), Paddle 5% + $0.50 per
  payment; Google Play 15% when it sells. Editable later, kept beside the date they were read.
- "Paid" is the first real charge after a free week (or straight away without one); a renewal is
  not a new payer.
- The store tells the app about trials, payments, cancellations and refunds through the
  notifications it already receives (RevenueCat, Paddle); no new outside service is added.
- App Store installs, impressions and Apple Search Ads spend stay in App Store Connect and Apple's
  ads console for now; bringing them in is a later step.
- The existing Numbers screen (usage, visits, sign-up funnel) is kept and becomes the first tab.
