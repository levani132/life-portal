# Quickstart: verifying phase 1 (spec 058)

1. Unit tests: `npx jest -c libs/shared/domain/jest.config.cts meal-guess` (meteredTokens) and
   `npx jest -c apps/api/jest.config.cts src/ai` (cache breakpoint in the request, lookup cap,
   cost per coach).
2. Integration: `INTEGRATION_MONGODB_URI=… npx jest -c integration/jest.config.cjs --runInBand
   integration/ai-chat` — a stubbed provider answering with many tool calls stops at the cap and
   the month row has `headCostMicros`.
3. Production check after deploy: Menu → AI economics. Ask the coach for a training plan with
   eight exercises; the answer costs roughly half of a similar one before (same model), and the
   server log line "AI chat turn: …" shows at most `lookupsPerAnswer` tool calls.
4. Admin: Menu → AI settings shows "Lookups per answer" for each tier; saving 5 makes the next plan
   request stop after five lookups.
