# Spec 050: A world food database

**Board:** LP-35 · **Epic:** Food · **Status:** built

## Why

A new person should find "banana" or a supermarket yoghurt without typing its label in. Today
logging searches only their own foods; Open Food Facts is reachable only from the new-food form.

The owner's decision (2026-11-29): free open data now — USDA FoodData Central for basic foods,
Open Food Facts for packaged food — and **every food anyone looks up is kept in our own database**.
Past a threshold of people, a commercial database is bought.

## What people see

1. In the log sheet's food search, from three letters, a **World database** section under their
   own foods: name, brand, source (USDA or Open Food Facts), kcal per 100 g/ml.
2. Tapping a result makes it their own food (once: tapping it again later gives the same food)
   and chooses it, ready for an amount.
3. A product they already added shows only as their own food.
4. Offline, the section says searching needs a connection; their own foods still work.
5. The new-food form's search uses the same database, USDA foods included.
6. The developer (Menu → Team integrations) sees the catalogue's size and starts the USDA import,
   which runs in the background and carries on by itself after a limit or a restart.

## Rules

- The catalogue (`world_foods`) has no `userId` and holds nothing about anyone; `uses` is a count.
- Every Open Food Facts product returned by a search or a scan is kept (with a calorie figure).
- Open Food Facts is asked only when the catalogue has fewer than 8 hits, within a server-wide
  budget below its per-address limits; past it, the catalogue alone answers.
- Adding copies the row into a `foods` row of the person's (or page's) own, with attribution. The
  catalogue is never referenced by a meal, so a later correction never moves a past day.
- ODbL attribution is shown with Open Food Facts results and kept on the copied food.
- The USDA key, when set, is sent only to USDA and never logged or returned.
- Assistants: `search_food_catalogue`, `add_catalogue_food`, `add_page_catalogue_food`.
- Privacy page: search words and barcodes go to Open Food Facts from the server.

## Out of scope

The camera barcode scanner (LP-36), a paid database, and offline catalogue copies.

## Tests

- `world-foods.spec.ts`: USDA mapping (mg, energy fallbacks, skipped foods), search words, budget.
- `integration/world-foods.integration.ts`: kept results, catalogue answers the next person, add
  once, barcode asked once, developer-only stats.
- `integration/page-assistant.integration.ts`: the three assistant tools.
