# Data model: Coach credits (spec 058)

## Phase 1

### `ai_usage` (existing, owned; per person per month)

| Field | Type | New | Meaning |
|---|---|---|---|
| chatTokens | int | changed | now **metered** tokens (input-token equivalents, R4) |
| chatCostMicros | int | | chat + summary cost, as before |
| headCostMicros | int | yes | the head coach's share of it |
| assistantCostMicros | int | yes | the assistant's share of it |

The new fields are counters incremented with `$inc`, where absent means 0, so `default: 0` is
right for them. They are not optional money facts, which must have no default.

### `ai_settings.value.tiers[tier]` (existing)

| Field | Type | New | Rule |
|---|---|---|---|
| lookupsPerAnswer | int 1–30 | yes | default 10; missing in saved settings reads as the default |

## Phase 3 (done; see docs/modules/ai.md "Coach credits")

### `coach_credit_lots` (new, owned)

| Field | Type | Meaning |
|---|---|---|
| userId | string | owner |
| credits | int | credits bought |
| boughtAt / expiresAt | Date | expiresAt = boughtAt + 12 months |
| provider, purchaseId | string | unique together: a purchase grants once |
| refundedAt | Date? | set on a confirmed refund; the lot then counts only what was used |

The balance is **derived** (FR-009a): `month grant + Σ live lots − credits(recorded cost since
the month started, then charged to lots oldest first)`; never stored.

### Settings (phase 3)

`creditMicros` (cost per credit, app-wide), per tier `creditsPerMonth`, `assistantReserveCredits`;
`chatTokensPerMonth` and the chat side of `budgetMicros` retired.
