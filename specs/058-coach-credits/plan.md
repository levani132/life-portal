# Implementation Plan: Coach credits — Head coach, Assistant coach and top-ups

**Branch**: main (session branch `claude/eloquent-fermat-cz2s4d`) | **Date**: 2026-12-06 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/058-coach-credits/spec.md`

## Summary

Make the coach cheap enough to talk to every day, then turn its allowance into credits that two
coaches draw on. Four phases, each shippable on its own:

1. **Cost** (this change): cache the whole conversation at every tool round, cap lookups per
   answer in code (not only in the instructions), record the real cost per coach, and meter the
   chat by cost-weighted tokens until credits replace the meter.
2. **Two coaches**: label every answer Head coach / Assistant coach, tell each its role, the
   header picker, @head / @assistant, resting.
3. **Credits**: one derived balance (granted − real cost in credits), monthly Plus credits,
   assistant reserve, the bar, the wall; the admin AI settings move from tokens to credits.
4. **Top-ups**: Paddle one-time price and an Apple consumable (RevenueCat), granted only from the
   providers' verified notifications; terms, pricing, LEGAL_VERSION.

## Technical Context

**Language/Version**: TypeScript (Node 22, NestJS 11 API; Next.js 16 web)

**Primary Dependencies**: `@anthropic-ai/sdk` (Messages API, prompt caching), OpenAI Responses
API over HTTP (automatic prefix caching), Mongoose 9; later RevenueCat (consumables) and Paddle
(one-time prices)

**Storage**: MongoDB — `ai_usage` (per person per month), `ai_daily_usage` (no person), new in
phase 3/4: `coach_credit_lots`

**Testing**: Jest unit tests (`apps/api`, `libs/shared/domain`), integration tests against Mongo
(`integration/`), e2e screen tests

**Target Platform**: the API on Render; web and the iPhone/Android apps (same web code)

**Project Type**: web service + web app (+ Capacitor apps)

**Performance Goals**: no extra latency per answer; caching shortens time to first token

**Constraints**: never show model names, tokens or costs to people (spec 053); every AI call goes
through `AiCoreService.grant()` and `record()`; money in integer micros/cents

**Scale/Scope**: one coach answer = 1–8 model rounds of ~20–35k input tokens

## Constitution Check

| Principle | Phase 1 | Later phases |
|---|---|---|
| I. Bounded module | All in `apps/api/src/ai` (chat-providers, ai-chat, ai-core) | Credits live in the AI module; top-ups in billing, which only grants lots through `AiCoreService` |
| II. Money is integer minor units | Costs stay integer micros (`costMicros`) | Credits are integers; lot sizes integers; prices in cents |
| III. Derived never persisted | Usage rows hold recorded facts (costs, counts) only | The credit balance is never stored: derived on read from lots + month grant − recorded cost (FR-009a) |
| IV. Single-sourced links | n/a | A lot references its purchase (provider + id) once |
| V. Pure projections | The cost-weighted token count is a pure function in `libs/shared/domain` (`meteredTokens`) | `creditBalance(grants, lots, costs, today)` pure, with tests |
| VI. Estimates labelled | n/a | Credits per answer are exact (recorded), not estimates |

Gates pass; no violations to justify.

## Project Structure

### Documentation (this feature)

```text
specs/058-coach-credits/
├── spec.md
├── plan.md              # this file
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/api.md
└── checklists/requirements.md
```

### Source Code (phase 1)

```text
apps/api/src/ai/chat-providers.ts   # cache breakpoint on the newest message every round; metered tokens
apps/api/src/ai/ai-chat.ts          # lookup cap per answer in the tool executor; coach of the answer
apps/api/src/ai/ai-core.ts          # settings: lookupsPerAnswer; record(): headCostMicros / assistantCostMicros, metered chat tokens
libs/shared/types/src/lib/ai.ts     # AiTierSettings.lookupsPerAnswer; AiUsageMe unchanged for people
libs/shared/domain/src/lib/meal-guess.ts  # meteredTokens(kinds, model)
apps/web/src/app/settings/ai/…      # admin: the new setting; economics: cost per coach
docs/modules/ai.md, docs/CHANGELOG.md, docs/DECISIONS.md
```

**Structure Decision**: everything stays in the existing AI module; phase 3 adds a credits
service there, phase 4 a top-up path in billing that calls into it.

## Admin AI settings across the phases (owner: "they should drastically change")

| Setting | Today | After phase 1 | After phase 3 |
|---|---|---|---|
| Chat model / fallback | per tier | same, now named **Head coach model** / **Assistant coach model** | same |
| Chat tokens a month | the visible meter | metered with cached reads at their price weight | **retired**: replaced by credits |
| Monthly AI budget ($) | past it, fallbacks | same | **retired** for chat: credits decide; kept for photos |
| Lookups per answer | — | **new**, per tier (default 10) | same |
| Credits per month (Plus) | — | — | **new** |
| Assistant reserve a month | — | — | **new** (in credits, at the assistant's cost) |
| Credit value (micros per credit) | — | — | **new**, one number for the whole app |
| Top-up packs | — | — | **new** (phase 4): credits, price per currency, store ids |
| Chat messages a day | spam cap | same | same |

## Complexity Tracking

None.
