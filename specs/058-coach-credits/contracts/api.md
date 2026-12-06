# API contract changes: Coach credits (spec 058)

## Phase 1

- `GET/PUT /ai/settings` (developer only): each tier gains `lookupsPerAnswer` (int 1–30,
  default 10).
- `GET /ai/economics` (developer only): each month gains `headCostMicros` and
  `assistantCostMicros` totals (no person).
- People's responses (`GET /ai/usage`, `/ai/plan`) are unchanged: still percentages.

## Phase 2 (planned)

- `ChatMessageView.coach?: 'head' | 'assistant'` on assistant messages.
- `POST /ai/chat` body: optional `coach: 'head' | 'assistant'` (the picker), and the message's
  leading `@head` / `@assistant` is read by the server.
- `GET /ai/chat` gains `coach: { picked, headResting?: { until } }`.

## Phase 3 (planned)

- `GET /ai/usage` gains `credits: { left, monthLeft, boughtLeft, nextExpiry?, resetsOn }` and
  `assistantReserve: { usedShare }`; the chat percentage is retired.

## Phase 4 (planned)

- `POST /billing/credits/checkout { pack, currency }` (web, Plus only) → Paddle transaction.
- RevenueCat webhook handles the consumable product (NON_RENEWING_PURCHASE) by re-reading the
  purchase and granting a lot once.
