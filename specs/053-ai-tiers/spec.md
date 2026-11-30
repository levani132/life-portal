# Spec 053: AI tiers, allowances and the developer's AI settings

Board: LP-53 (pricing), LP-63 (admin settings), LP-64 (usage and warnings), LP-65 (economics),
LP-68 (entitlements: trial and gifts; payments later). Owner's decisions of 2026-11-29/30.

## What people get

- Every account has a tier: **Free**, **Trial** (an opt-in free week, once) or **Plus**.
- Free gets the strong photo model for a few photos a month (3), so the first impression is the
  good one; Plus gets it for every meal (150 a month). Answering the AI's questions is free.
- Running out never breaks anything: past the month's AI budget the standard (cheaper) model takes
  over; past the photo allowance the camera says so and offers search.
- Menu → AI this month shows photos used and chat as a percentage. A notification warns only when
  someone is on pace to run out, not merely at a fixed percentage.
- The trial is offered once during setup with "Not now", then reminded gently in Menu at most
  three times, three weeks apart. No card. Nothing renews.

## What the developer gets

- Menu → AI settings: per tier the models (photo, chat, each with a fallback), allowances,
  budget and features; per provider on/off and a monthly cap; trial length; price. Applies within
  30 seconds; every change is in a history.
- Menu → AI economics: estimated revenue and recorded cost per tier, per provider, quality of the
  meal guess per model, and people with abnormal use.
- Menu → People: give or take back Plus.

## Acceptance

Covered by `integration/ai-core.integration.ts` and `integration/meal-guess.integration.ts`, and
`libs/shared/domain/src/lib/ai.spec.ts` for the pure rules. See `docs/modules/ai.md`.
