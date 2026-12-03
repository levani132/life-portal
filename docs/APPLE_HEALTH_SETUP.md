# Apple Health and Health Connect

**LP-133: Android reads Health Connect through the same plugin name and calls**
(`LpHealthPlugin.kt`): hourly totals from `aggregateGroupByDuration`, weights and other apps'
exercise sessions (the changes token is the "anchor"), writes with `clientRecordId` / version (a
day's meals deleted and written again; an app may delete only its own records), and background
weigh-ins through a WorkManager job every 15 minutes (`LpHealthWorker`; Health Connect wakes no
app), which needs Health Connect's background-read permission. Uploads carry `provider:
'healthConnect'`: hours are stored under the source "Health Connect" and weigh-ins with `source:
'healthConnect'`. The upload key is kept in the app's private storage. The manifest declares the
health permissions, the `ACTION_SHOW_PERMISSIONS_RATIONALE` intent and Android 14's
`VIEW_PERMISSION_USAGE` alias, both opening the privacy policy, and minimum Android 8 (API 26).
Google Play needs the Health Connect declaration in the Play Console before a release.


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

## Step 2: writing, and weigh-ins in the background

- **Writing** (Settings → Apple Health → Save to Apple Health; each kind its own switch and its own
  permission, asked when switched on; `lp.health.write:<userId>` on the phone). After each sync,
  `writeToHealth()` writes what the server has: finished workouts of the last 30 days (strength
  training), weigh-ins typed in LifePortal (never one with `source`, so nothing echoes), and the
  meals of today and yesterday (energy, protein, carbs, fat). Workouts and weigh-ins carry
  `HKMetadataKeySyncIdentifier` `lifeportal:<kind>:<id>` and a version, so Health replaces them on
  a rewrite; a day's meals replace everything LifePortal wrote for that day, so a deleted meal goes
  too. Reading skips samples LifePortal wrote itself (by bundle id).
- **Background weigh-ins**: `LpHealthBackground` (started in `AppDelegate` at every launch) keeps
  an `HKObserverQuery` on body mass with background delivery, reads what is new with an
  `HKAnchoredObjectQuery` (the anchor moves only after a delivered upload) and posts the day's
  latest weights to `POST /nutrition/health/device-upload` with the phone's **upload key**
  (`x-health-key`), never the person's session: refreshing the session from the background would
  race the web app's own and sign the person out. The key comes from `POST
  /nutrition/health/device-key` once per phone and account, is kept in the Keychain (after first
  unlock, this device only), can only send Health readings for that account, and is stored on the
  server as a SHA-256 (`nutrition_health.deviceKeys`, newest five). Disconnect deletes the
  connection and so every key; sign-out deletes the phone's copy. Needs the "HealthKit Background
  Delivery" capability; without it the scale's weigh-ins arrive when the app opens.

## Offline

Nothing is kept on our side while the phone is offline: Apple Health or Health Connect is the
buffer. Every marker of "sent up to here" moves only after the server took the upload: the last
sync time (activity and weights, read again from there, with a three-hour overlap, up to 60 days
back), the workouts' anchor, the iPhone's background weight anchor and the Android job's changes
token (that job also runs only with a connection, and retries). Writing to Health is built from the
server's data, so it runs on the next sync online.

## A phone used by someone else

Apple Health belongs to the phone's owner, and once they allowed LifePortal, iOS asks nobody
again. So, for a person signed in on a borrowed phone:

- Nothing syncs or writes for them by itself: "this phone syncs Health" and the write switches are
  kept per account (`lp.health.synced:<userId>`, `lp.health.write:<userId>`).
- Connect asks "Is this your iPhone?" first, naming the account.
- The phone's background key belongs to one account (`lp.health.backgroundOwner`):
  `claimHealthPhone()` deletes it as soon as another account, or nobody, is signed in, and every
  kind of sign-out (Sign out, or a session the server ended) forgets that account's Health on the
  phone. The key could never send into another account anyway: it only knows its own.
- Nothing LifePortal wrote into Health is ever read back, so a borrower's saved meals or weights
  never come back into the owner's account.
- Never an overwrite: imported weights fill only days without a weigh-in of the person's own.
  Disconnect can also remove every weigh-in Health brought in (`DELETE /nutrition/health?weighIns=imported`).

Still to do: workouts from other apps (shown in Training, not counted as ours).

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
