# Apple Health

**LP-132 (2026-12-03): the iPhone app reads Apple Health itself; the Shortcut is retired, on the
website too.** Only the owner used it, and a Shortcut is not acceptable for production.

## How it works

- `LpHealthPlugin.swift` (the app's own plugin) asks once with the system's sheet, then reads:
  - steps and active energy as **hourly totals** (`HKStatisticsCollectionQuery`, cumulative sum),
    which HealthKit computes with its own source priority, so iPhone and Watch are not summed;
  - body-mass samples, reduced on the phone to one per day (the day's latest, `dailyWeights()`).
- `lib/native-health.ts` sends them with the person's own session to
  `POST /api/nutrition/health/native` (`{hours, weights}`): 14 days of activity and a year of
  weights the first time, then everything since the last sync with a three-hour overlap (an hour
  still going on was sent half-full). It syncs when the app opens and when it returns after 15
  minutes, for an account this phone already syncs; Settings → Apple Health connects, syncs now
  and disconnects.
- Each hour is stored as one sample with id `type:start` and source `Apple Health`, so an hour
  sent again replaces itself. The first upload pairs the account (`nutrition_health`).
- Weights become weigh-ins with `source: 'appleHealth'`: only on days with no weigh-in, and they
  update only their own days. Editing a weigh-in in the app clears `source`, so the day is the
  person's from then on (`NutritionService.importWeighIns`).
- Disconnect deletes the connection and every imported sample; weigh-ins stay (they are the
  person's measurements).
- The app needs the **HealthKit capability** (Xcode → App target → Signing & Capabilities →
  + Capability → HealthKit). Without it the plugin answers `unavailable` and the app says so.

Still to do (LP-132 step 2): writing our workouts, weigh-ins and nutrition to Health, workouts
from other apps, and background delivery (`HKObserverQuery`) so a scale's weigh-in arrives
without opening the app.

## Model and coverage policy

Mifflin–St Jeor / measured resting rate / measured lean-mass equation remain as before.
New everyday movement fractions of resting rate: sitting 0.15, mixed/varies 0.30, moving 0.50,
demanding 0.75. These are explicit planning heuristics, not measured PAL categories.
Exercise net kcal = `(MET − 1) × kg × hours × sessions/week / 7`. MET assumptions are
3.5 strength (including normal rests), 5 walking/running, 6 cycling/swimming/sports, 4.5 mixed.
Broad mixed activities are uncertain; no precision is claimed. Digestion is estimated at 10%
of maintenance: `(resting + everyday + exercise) / 0.9`. Existing goal percentages, guardrails
and manual starting-target overrides remain. Brain energy is already in resting expenditure.
Legacy all-activity targets are preserved until the separate movement question is answered;
no activity adjustment is applied to that inseparable legacy multiplier.

For new profiles, expected replaceable movement is distributed over 07:00–23:00 local time,
an explicit forecast assumption (not detected sleep). Only sampled matching intervals replace
it; future/missing intervals retain forecasts. Overlapping raw sources use stable source-name,
then sample-ID priority, picking one source per interval. This avoids summing devices but is
**not** a reproduction of HealthKit's source-prioritized statistics. Same-source overlapping
samples also use one interval rather than summing. Under-counting is possible and is disclosed.

`adjustment = max(0, recorded active kcal − expected kcal in matched sampled intervals)`.
`current target = starting target + adjustment`. Digestion/resting/goal adjustment are never
replaced. No downward adjustment is enabled: Health exposes neither assured wear coverage
nor permission-denial evidence sufficient to prove inactivity (HealthKit does not say whether reading was refused either). Recorded active energy
always wins: in an hour that has any, steps add nothing. An hour with steps and **no** active
energy (an iPhone without a Watch) is estimated with `stepsActiveKcal()`: stride 0.415 × height,
times about 0.5 kcal per kg per km of net walking cost, with the latest weigh-in; that hour then
counts as covered in full (a phone's step samples cover only the moving minutes). Without height
or a weigh-in there is no estimate. The estimate is labelled (`estimatedKcal` per hour,
`estimatedFromStepsKcal` in total) and drawn fainter. Workout energy is never added. Macros retain their starting goals.
Daily storage buckets retain historical samples. Recent uploads replace only matching
source/type/ID records and preserve all unreceived records. Empty uploads never delete data.
Revocation deletes stored uploads. Timestamps are normalized to UTC; displayed day
assignment uses the profile timezone and day-start hour, including DST.

## Sources

- [Mifflin–St Jeor original equation](https://pubmed.ncbi.nlm.nih.gov/2305711/)
- [2024 Adult Compendium](https://pacompendium.com/)
- [Apple active energy type](https://developer.apple.com/documentation/healthkit/hkquantitytypeidentifier/activeenergyburned)
