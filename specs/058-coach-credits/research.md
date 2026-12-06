# Research: Coach credits (spec 058)

## R1. Caching the conversation, not only the instructions

- **Decision**: on Anthropic, put a cache breakpoint (`cache_control: ephemeral`) on the newest
  message at every round, besides the existing one on the fixed instructions. Two of the four
  allowed breakpoints. On OpenAI nothing changes: its Responses API caches the longest repeated
  prefix by itself.
- **Rationale**: the log shows answers of 2–8 rounds; each round re-sends everything before it.
  With the breakpoint, round n+1 reads rounds 1..n at the cache-read price (10% of input) and pays
  the cache-write premium (125%) only on what is new. The person's context block (their day) sits
  after the fixed breakpoint, so it is written once per answer and read in later rounds.
- **Alternatives**: caching only the system prompt (today: tool rounds are paid in full);
  trimming history harder (loses quality); summarising tool results (later, if needed).

## R2. Fewer lookups

- **Decision**: enforce a per-answer cap on tool calls in the executor (`lookupsPerAnswer`, admin
  setting, default 10). Past it, every further call answers "Lookup limit reached for this answer:
  answer with what you have, and say what you could not check." — a text result, never a throw
  (spec 054). The rounds cap (8) stays.
- **Rationale**: `search_exercises` already accepts several names separated by ";", and the
  instructions ask for one call, but the model made 18 calls for one plan. Instructions are not
  enough; a cap is. Parallel calls in one round cost little extra; rounds are what cost, and they
  are now cached.
- **Alternatives**: merging repeated `search_exercises` calls server-side (complex, fragile);
  removing tools (loses abilities).

## R3. Real cost per coach

- **Decision**: the answering model is the **head coach** when it is the tier's chat model and the
  **assistant** otherwise (fallback). `record()` adds the cost to `headCostMicros` or
  `assistantCostMicros` on the person's month row (chat and summary), beside `chatCostMicros`.
- **Rationale**: phase 3 derives credits from recorded cost per coach; recording it now gives real
  numbers to set credit sizes from.

## R4. The visible meter until credits

- **Decision**: count chat tokens by price weight: fresh input ×1, cache writes ×1.25, cache reads
  ×0.1, output by the model's output/input price ratio — i.e. "input-token equivalents". A pure
  function `meteredTokens()` in the domain lib, tested.
- **Rationale**: today cached reads count in full, so caching would not help the meter people see
  (it stops them at ~100 messages). Weighted, the meter follows our cost until credits replace it.
- **Alternatives**: switching the meter to dollars now (that is phase 3's credits; doing it twice
  is waste).

## R5. How the big providers treat credits (for phases 3–4)

- Subscriptions' included usage resets each period and never rolls over; bought API credits
  expire 12 months after purchase (Anthropic, OpenAI). Spec 058 follows that (FR-010).
