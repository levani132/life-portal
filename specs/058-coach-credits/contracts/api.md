# API contract changes: Coach credits (spec 058)

## Phase 1

- `GET/PUT /ai/settings` (developer only): each tier gains `lookupsPerAnswer` (int 1–30,
  default 10).
- `GET /ai/economics` (developer only): each month gains `headCostMicros` and
  `assistantCostMicros` totals (no person).
- People's responses (`GET /ai/usage`, `/ai/plan`) are unchanged: still percentages.

## Phase 2 (done)

- `AiChatMessage.coach?: 'head' | 'assistant'` on answers (older ones from `onStandard`), and
  `headResting?: { until? }` on an answer to @head while the head coach rested.
- `PUT /ai/chat/coach { coach }` (Plus and its free week; 403 `AI_NOT_IN_TIER` on Free): the
  header's pick, kept until changed. A message's leading `@head` / `@assistant` is read by the
  server for that message only; the stored message keeps it, the model does not see it.
- `GET /ai/chat` gains `coach: { picked, choosable, headResting?: { until? } }`.

## Phase 3 (done; see docs/modules/ai.md "Coach credits")

- `GET /ai/usage` gains `credits: { left, monthLeft, boughtLeft, nextExpiry?, resetsOn }` and
  `assistantReserve: { usedShare }`; the chat percentage is retired.

## Phase 4 (done; see docs/modules/billing.md "Coach credits")

- `POST /billing/credits/checkout { pack, currency }` (web, Plus only) → Paddle transaction.
- RevenueCat webhook handles the consumable product (NON_RENEWING_PURCHASE) by re-reading the
  purchase and granting a lot once.
