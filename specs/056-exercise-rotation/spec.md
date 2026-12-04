# Feature Specification: Exercise rotation

**Feature Branch**: `056-exercise-rotation`

**Created**: 2026-12-04

**Status**: Draft

**Input**: User description: "Exercise rotation in training plans. A plan exercise (a slot on a plan day) can have alternatives, e.g. Bench press / Chest press / Incline dumbbell press. Two modes per slot: rotate in order (A, B, C, A… — the next one is picked automatically when the plan day's workout starts, derived from history: which option was done last time on this plan day, never stored as a counter), or pick when starting. On the workout screen the exercise shows a small "1 of 3" chip; tapping it swaps to another option through the existing swap (a swap is a new row, spec 023), so history stays correct. Records, ranks and progress stay per exercise. Planned sets/reps/rest targets can be shared across the options or set per option. Plan sharing/copying (spec 036) carries the alternatives. Owner's use case: a simple push/pull/legs plan where the first push exercise alternates between bench press and chest press on every next push day. Works offline like starting a plan workout today (spec 028: the start is computed on the device from the cached plan and history). The page assistant (pages can build plans) gets the same ability."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A plan slot rotates between exercises (Priority: P1)

The owner trains push/pull/legs. On push day the first exercise should be bench press one time and
chest press the next. In the plan editor they open the push day's first exercise, add chest press
as an alternative and leave the slot on "rotate in order". Every time they start push day, the
workout opens with whichever option comes after the one they did last time; they never change it
by hand.

**Why this priority**: This is the whole request. Without it nothing else in the feature matters.

**Independent Test**: Build a one-day plan whose first slot has two options in rotate mode. Start
it, log a set on the first option, finish. Start it again: the second option is there. Finish,
start again: the first option is back.

**Acceptance Scenarios**:

1. **Given** a slot with options Bench press then Chest press in rotate mode and no workouts from
   this plan day yet, **When** the day is started, **Then** the workout has Bench press in that
   slot.
2. **Given** the last finished workout of this plan day logged sets on Bench press in that slot,
   **When** the day is started, **Then** the workout has Chest press there.
3. **Given** the last finished workout of this plan day logged sets on the last option, **When**
   the day is started, **Then** the rotation wraps to the first option.
4. **Given** the slot was skipped (no sets logged) last time, **When** the day is started,
   **Then** the same option as last time is offered again: an option only counts as done when at
   least one set was logged on it.
5. **Given** the phone has no connection but the plan and its recent workouts are on the device,
   **When** the day is started, **Then** the same option is chosen as it would be online.

---

### User Story 2 - Switching option during the workout (Priority: P1)

In the workout, a slot with alternatives shows a small "1 of 3" chip next to the exercise name.
Tapping it lists the slot's options; picking one swaps the exercise in place, keeping the slot's
planned sets, rest and superset.

**Why this priority**: The automatic choice is sometimes wrong for the day (the machine is taken).
Changing it must be one tap, or the rotation becomes a nuisance.

**Independent Test**: Start a day with a rotating slot, tap the chip, pick another option: the
exercise changes and the planned sets stay. Finish with a set logged on it; the next start
rotates from the option actually done.

**Acceptance Scenarios**:

1. **Given** a workout exercise from a slot with alternatives and no sets logged, **When** another
   option is picked from the chip, **Then** the exercise is replaced in the same place with the
   slot's targets (the option's own targets when it has them).
2. **Given** a set is already logged on it, **When** the chip is tapped, **Then** it explains that
   an exercise with logged sets cannot be swapped, and nothing changes.
3. **Given** the person switched option during the workout and logged sets, **When** the workout
   is finished, **Then** the post-workout plan update does not propose replacing the plan's
   exercise: switching between a slot's own options is not a change to the plan.
4. **Given** the person swapped to an exercise that is *not* one of the slot's options, **When**
   the workout is finished, **Then** the plan update proposes the replacement as it does today, and
   the next start rotates from the option before the swap (the swap did not complete an option).

---

### User Story 3 - Pick when starting (Priority: P2)

Some slots are a choice of the day rather than a cycle (whatever squat variation feels right). In
"pick when starting" mode, starting the day asks once, for each such slot, which option to do,
with the last one done marked. The person taps one and the workout opens.

**Why this priority**: Useful, but rotate mode plus the chip already covers choosing by hand.

**Independent Test**: A day with one pick-mode slot: starting shows the question with the options
and the last-done marked; choosing one opens the workout with it.

**Acceptance Scenarios**:

1. **Given** a day with a pick-mode slot, **When** it is started, **Then** a single sheet asks for
   that slot's option before the workout opens, with "last time" next to the last option done.
2. **Given** that sheet, **When** the person dismisses it, **Then** no workout is started.
3. **Given** a start from somewhere that cannot ask (the lock screen, an assistant), **When** the
   day is started, **Then** pick-mode slots fall back to the rotate rule.

---

### User Story 4 - Editing a slot's options (Priority: P1)

In the plan editor, a plan exercise has "Alternatives": add from the exercise picker, remove,
reorder (the order is the rotation's order), and choose the mode. The slot's sets, reps and rest
apply to every option unless an option is given its own targets.

**Why this priority**: Without editing there is nothing to rotate.

**Independent Test**: Add two alternatives to a slot, reorder them, give one its own targets,
save, reopen: everything is as left.

**Acceptance Scenarios**:

1. **Given** a plan exercise, **When** an alternative is added, **Then** the slot shows its
   options in order, the first being the original exercise, and the mode defaults to rotate.
2. **Given** an option of a different kind of measure (bodyweight or time where the slot is
   weight and reps), **When** it is added, **Then** it must get its own targets before saving,
   because the slot's targets do not fit it.
3. **Given** a slot with options, **When** all alternatives are removed, **Then** it is an ordinary
   plan exercise again, with no chip in workouts.
4. **Given** an exercise is already an option in that slot, **When** it is added again, **Then** it
   is refused (an option appears once per slot).

---

### User Story 5 - Sharing, copying and assistants (Priority: P3)

A shared plan shows a slot's options. Copying the plan copies them too (with the exercises, as a
copy does today). A page's assistant can create and change plans with alternatives through its
tools, as pages can in the app.

**Why this priority**: Needed for the feature to be complete across the app, after the core works.

**Independent Test**: Share a plan with a rotating slot; a friend copies it and their copy rotates
the same way. An assistant creates a plan with alternatives through its tool and the plan editor
shows them.

**Acceptance Scenarios**:

1. **Given** a shared plan with alternatives, **When** a viewer copies it, **Then** their copy has
   the same options, order, mode and per-option targets, and no history of the sharer's.
2. **Given** a page's assistant, **When** it creates or updates a plan with alternatives through
   its tool, **Then** the plan has them, with the same rules as the editor (no duplicates, own
   targets for a different measure).

### Edge Cases

- An option's exercise is deleted from the person's library: it disappears from the slot; if only
  the original remains, the slot is ordinary again. A workout already started keeps its frozen
  snapshot, as today.
- The last workout of the day was done on an exercise that is no longer an option (removed from
  the slot since): it does not count; the rotation continues from the newest workout done on an
  option, or starts at the first when there is none.
- Two workouts of the same plan day on one date: "last time" means the most recently finished.
- A workout started from an older version of the plan (before alternatives were added) counts by
  which exercise it logged: if that exercise is an option now, the rotation continues after it.
- The day is started on another device, or offline and synced later: each device computes the
  option from the workouts it knows; a start already sent keeps the option it was started with.
- Supersets: a slot inside a superset keeps its superset whichever option is chosen.
- A slot with more options than fit: the chip shows "2 of 4"; the list scrolls.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: A plan exercise MUST be able to hold up to 4 options in total (the exercise itself
  and up to 3 alternatives), ordered, each a distinct exercise from the person's library or the
  shared catalogue.
- **FR-002**: A plan exercise with options MUST have a mode: *rotate in order* (default) or *pick
  when starting*.
- **FR-003**: The slot's planned sets, reps, rest, note and superset MUST apply to every option,
  except that an option MAY have its own targets; an option whose measure differs from the
  slot's MUST have its own targets.
- **FR-004**: When a plan day is started, each rotating slot MUST get the option after the one on
  which sets were last logged in a finished workout from this plan day's slot, wrapping to the
  first; with no such workout, or when that exercise is no longer an option, the first option.
- **FR-005**: Which option comes next MUST be worked out from the workout history each time; no
  counter or "next" marker is stored.
- **FR-006**: A slot counts as done on an option only if at least one set was logged on it;
  skipped or empty slots do not advance the rotation.
- **FR-007**: Starting MUST give the same option offline as online for the same history known to
  the device.
- **FR-008**: Pick-mode slots MUST be asked for in one sheet before the workout opens, marking the
  last option done; where the start cannot ask, the rotate rule applies.
- **FR-009**: A workout exercise from a slot with options MUST show which option it is ("2 of 3")
  and let the person switch to another option in one tap while no set is logged on it, using the
  existing swap; with a set logged it MUST say why it cannot.
- **FR-010**: Switching between a slot's own options MUST NOT be proposed as a change to the plan
  after the workout; a swap to an exercise outside the options MUST be proposed as today.
- **FR-011**: Records, ranks, history and progress MUST stay per exercise; nothing is merged
  across a slot's options.
- **FR-012**: Shared plans MUST show a slot's options; copying a plan MUST copy options, order,
  mode and per-option targets, adding the exercises to the viewer's library as copying does today.
- **FR-013**: The page assistant's plan tools MUST read and write options with the same rules as
  the editor.
- **FR-014**: Planned targets frozen into a workout at start MUST be the chosen option's targets
  (own or the slot's), frozen as today and never refreshed.
- **FR-015**: Plans without options MUST behave exactly as before.

### Key Entities

- **Plan exercise (slot)**: an exercise on a plan day, now optionally with *options*: an ordered
  list of alternative exercises, each with optional own targets, and a *mode* (rotate or pick).
- **Workout exercise**: unchanged; it already records which plan slot it came from, which is what
  the rotation reads.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: On a plan day with a two-option rotating slot, ten consecutive starts alternate
  between the options every time a set was logged, with no manual change.
- **SC-002**: Switching a workout exercise to another option takes one tap on the chip and one on
  the option.
- **SC-003**: Setting up a rotating slot from an ordinary plan exercise takes under 30 seconds.
- **SC-004**: Starting a plan day offline chooses the same options as online in 100% of cases for
  the same history.
- **SC-005**: Existing plans and workouts look and behave exactly as before (no visible change
  unless options are added).

## Assumptions

- "Last time" is the most recently finished workout started from the same plan day; workouts not
  started from the plan do not move the rotation, even if they logged the same exercise.
- The limit of 4 options per slot keeps the chip and the start sheet small; it can be raised.
- An option's own targets are the same kinds as the slot's (sets with reps, weight, time or
  distance per its measure); per-option rest and note are not needed for the first version.
- Weights suggested for a set keep coming from that exercise's own last performance, as today.
- The lock screen and Live Activity show whichever option the workout has; they need no change.
- Pages can build plans (spec 040), so the page assistant tool is part of this feature, per the
  rule that assistants can do what pages can.
