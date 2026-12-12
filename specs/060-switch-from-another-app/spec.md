# Feature Specification: Switch from another app — import history and carry over a streak

**Feature Branch**: `claude/eloquent-fermat-cz2s4d` (main)

**Created**: 2026-12-07

**Status**: Draft

**Input**: Owner, 2026-12-07: "if someone is already using another app, maybe they have their
streaks there and so on, how can we make it easy for them to onboard to us?" Decided with the
owner: bring over real history by importing it; let people state an earlier streak, clearly
marked as their own claim; nothing imported or claimed counts where people are compared or
rewarded.

## Why

The cost of switching to LifePortal is the history people leave behind: months of workouts and
weigh-ins, and a streak they are proud of. If that history comes with them, "one app instead of
two" is an easy move; if not, they stay where their history is. It is also an advertising line:
"Bring your history. Leave the second app."

## User Scenarios & Testing *(mandatory)*

### User Story 1 — Bring my workouts from Hevy or Strong (Priority: P1)

A lifter exports their workouts from Hevy or Strong as a file, chooses it in LifePortal, sees what
will come over (how many workouts, from which date to which, which exercises are matched to ours
and which become their own), confirms, and finds their whole history in Training: past workouts,
records and charts.

**Why this priority**: Lifters who track food are the primary audience, and their workout history
is the biggest thing keeping them in another app.

**Independent Test**: A sample export of each format imports into the expected workouts, sets,
weights and dates; importing the same file again adds nothing.

**Acceptance Scenarios**:

1. **Given** a Strong export with 120 workouts, **When** the person imports it, **Then** the
   preview says 120 workouts from the first to the last date, and after confirming, Training's
   history shows them with every set.
2. **Given** weights in pounds in the file, **When** imported, **Then** they are stored correctly
   and shown in the person's own unit.
3. **Given** an exercise name we know ("Bench Press (Barbell)"), **When** imported, **Then** it maps
   to our exercise; an unknown one becomes the person's own exercise with that name.
4. **Given** the same file imported twice, **When** the second import runs, **Then** no workout is
   duplicated.
5. **Given** a file that is not a workout export, **When** chosen, **Then** the person is told what
   was expected, and nothing is saved.

---

### User Story 2 — Carry over my streak (Priority: P1)

A person who kept a streak elsewhere says so: "I had a 120-day streak in MyFitnessPal". LifePortal
shows it as their own claim ("120 days before LifePortal, self-reported") and their streak here
continues from it with a mark that says so. They can change or remove it at any time.

**Acceptance Scenarios**:

1. **Given** a person states 120 days and logs today, **When** they look at their streak, **Then**
   it reads 121 with "includes 120 days before LifePortal, self-reported".
2. **Given** the streak breaks, **When** it restarts, **Then** the carried days are gone from it
   and stay only as the "before LifePortal" line.
3. **Given** a carried streak, **When** badges, challenges or anything comparing people is worked
   out, **Then** the carried days count for nothing.

---

### User Story 3 — Bring my weight and workouts from Apple Health (Priority: P2)

In the iPhone app, a person allows reading their past weight and workouts from Apple Health and
gets their weight trend and workout history from before LifePortal.

**Acceptance Scenarios**:

1. **Given** two years of weigh-ins in Apple Health, **When** the person imports them, **Then** the
   weight chart shows them, marked as imported.

---

### User Story 4 — Bring my food history (Priority: P3)

A person exports their nutrition from MyFitnessPal or Cronometer and imports each day's calories
and macros, so their food trends start before LifePortal.

**Acceptance Scenarios**:

1. **Given** 90 days of daily totals, **When** imported, **Then** the food trends show those days,
   marked as imported, without pretending to know each food.

---

### User Story 5 — Offered at the right moment (Priority: P2)

Setup asks "Coming from another app?" with Hevy or Strong, Apple Health, MyFitnessPal or
Cronometer, and "I had a streak". Every option can be skipped and is also in Menu later.

### Edge Cases

- Files with tabs instead of commas, a byte-order mark, quoted fields, or Windows line endings.
- A file of tens of thousands of sets: the import finishes or says how far it got, never half-saves
  silently.
- Dates without a time zone are read as the person's local day.
- Exercises measured in time or distance (planks, runs) keep their own measure.
- Deleting the account deletes imported rows like any other; the uploaded file is never kept.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: People MUST be able to import a Hevy or Strong workout export, recognised by its
  column names, with a preview before anything is saved.
- **FR-002**: Imported workouts, sets and weigh-ins MUST be marked as imported, with where they came
  from, and shown as such.
- **FR-003**: An import MUST be repeatable without duplicates.
- **FR-004**: Weights MUST be stored in the app's unit (whole grams) whatever unit the file uses.
- **FR-005**: Exercises MUST be matched to the app's exercises by name where possible, and otherwise
  created as the person's own.
- **FR-006**: People MUST be able to state an earlier streak (a number of days and, optionally, the
  app), change it and remove it; it MUST always be shown as self-reported.
- **FR-007**: Imported data and a carried streak MUST NOT count toward badges, challenges, levels,
  or any ranking or figure shown to other people; they count for the person's own history, records
  and charts. *Amended (owner, 2026-12-12, LP-291): the training streak counts imported workouts,
  for other people too.*
- **FR-008**: The uploaded file MUST be read once and not kept.
- **FR-009**: Setup MUST offer the imports and the carried streak, all skippable, and Menu MUST keep
  them available.
- **FR-010**: The privacy page MUST say that imports are read from the file the person chooses and
  not kept.

### Key Entities

- **Import**: who, from which app, when, how many workouts or days, and the key that makes it
  repeatable.
- **Imported workout**: a finished workout marked with where it came from.
- **Carried streak**: a number of days, an optional app name, and the day it was stated.

## Success Criteria *(mandatory)*

- **SC-001**: A Strong or Hevy export of a year of workouts imports in under a minute.
- **SC-002**: Every set in a sample file arrives with its weight, reps and date (tested).
- **SC-003**: Re-importing a file creates no duplicates (tested).
- **SC-004**: Nothing imported or carried changes a badge, a challenge or a rank (tested).

## Assumptions

- Export formats are not officially documented: one row per set with date, workout name, duration,
  exercise, set order, weight, reps, distance, seconds, notes and RPE, as described by third-party
  guides ([Strong format](https://repstack.pages.dev/tools/strong-csv-template/),
  [switching guide](https://lastlift.pages.dev/articles/how-to-switch-workout-tracker-apps/),
  [Hevy export](https://help.hevyapp.com/hc/en-us/articles/38001424401943-How-to-Import-Strong-App-CSV-Files-and-Export-Your-Data-in-Hevy)).
  Columns are recognised by name and the preview shows what was understood.
- MyFitnessPal's export is a Premium feature there; daily totals are what most exports carry.
- Apple Health import uses the access the app already asks for, extended to past data.
- Liftoff (owner, 2026-12-07: the owner uses it): no official export was found; an unofficial
  command-line tool exports workouts as JSON ([liftoff-export-cli](https://github.lionck.workers.dev/quantcli/liftoff-export-cli)).
  If the app has its own export, its format is read like the others; otherwise its JSON, and Apple
  Health for workouts without sets.
- Order of work: carried streak and Hevy/Strong first, then Apple Health, then food history.
