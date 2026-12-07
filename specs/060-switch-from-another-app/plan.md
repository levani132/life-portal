# Plan: Switch from another app (spec 060), slice 1: workout files

## What the files look like

- **Strong and Liftoff** share one CSV header (checked on a real Liftoff export, 2026-12-07):
  `Date,Duration,Workout Name,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,RPE,Notes`.
  One row per set. `Date` is the workout's local start (`2026-06-11 21:39:59`, no zone),
  `Duration` is `02 hours 00 minutes 00 seconds`, `Set Order` starts at 0, `Workout Name` may be
  empty, `Weight` carries no unit. Liftoff writes kilograms converted to pounds (44.092452437 =
  20 kg); timed sets (planks) have `Seconds` and no reps.
- **Hevy**: `title,start_time,end_time,description,exercise_title,superset_id,exercise_notes,
  set_index,set_type,weight_kg|weight_lbs,reps,distance_km|distance_miles,duration_seconds,rpe`
  (the unit is in the column name). Recognised by name; unverified on a real file yet.

## Design

- **Pure parsing in `libs/shared/domain/src/lib/workout-import.ts`** (tested): CSV with quotes,
  a byte-order mark and tabs; the format from the header; workouts grouped by start; the weight
  unit for headers without one (the unit in which most weights are round, to a quarter kilogram
  or pound); durations; whole grams, seconds and metres.
- **Exercises**: each distinct name is matched by the server with the app's own exercise search
  (`rankExercises`, the person's exercises and the catalogue). The preview shows the best match
  per name; the person can change it or choose "create as my own".
- **`POST /training/import/preview`** `{text}` → format, unit, workouts, date range, sets, and a
  row per exercise name with suggestions. Nothing is saved. The file text is never stored.
- **`POST /training/import`** `{text, unit, tzOffsetMinutes, exercises: {name: exerciseId | 'new'}}`
  → finished workouts with `imported: {source}`; each workout's `requestId` is
  `import:<source>:<start>`, so a second import of the same file adds nothing (the existing unique
  index on `userId + requestId`). Snapshots are built by the server as for any workout.
- **Never compared**: an imported workout counts for the person's own history, records and
  charts. It is left out of levels (XP), strength ranks, badges, challenges, the portal's training
  widget, posts, usage counts, "this week" and the week streak.
- **Web**: Menu → Your data and account → "Import from another app", and the setup step later.

## The carried streak (slice 2)

`user_settings.carriedStreak {days, app?, statedOn}`; `carriedStreak()` in the domain adds the
days while the streak that was running when it was stated has not broken. Shown with
"self-reported"; never read by badges or challenges.
