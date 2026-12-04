# Implementation Plan: Exercise rotation

**Spec**: [spec.md](./spec.md) · **Created**: 2026-12-04

## Summary

A plan exercise ("slot") gains `alternatives` (up to 3, each an exercise with optional own
targets) and `rotation` (`rotate` | `pick`). Which option a start uses is decided by a pure domain
function from the slot's options and the option last done on it; "last done" is derived on read
from finished workouts of that plan day (never stored). The device decides at start (online and
offline alike) and sends its choices with `POST /training/sessions`; the server checks each choice
is an option and otherwise applies the same rule. The options are frozen into the workout row's
`planned.options` at start (like `planned.targets`), which is what the "2 of 3" chip and the swap
read, so both work offline.

## Constitution check

- I (bounded module): all in Training; posts carry the snapshot as today.
- II (integers): targets unchanged.
- III (derived never persisted): the next option and "last done" are computed from workouts; no
  counter. `planned.options` is a frozen copy like `planned.targets` (the existing exception).
- V (pure projections): `libs/shared/domain/src/lib/training-rotation.ts`, no clock.
- Offline (spec 027/028): start computed on the device from the cached plan detail, which carries
  `lastDoneExerciseId` per slot.

## Data

- `training_plans.workouts.exercises[]`: `alternatives?: [{exerciseId, targets?}]`, `rotation?`.
- `workout_exercises.planned.options?: [{exerciseId, name, targets}]` (effective targets).
- No new collection, so `ACCOUNT_PLAN` is unchanged.

## API

- Plan read/write (`PlanExerciseInput`, `PlanExerciseDetail`) carry `alternatives`, `rotation`;
  detail adds per-alternative exercise info and `lastDoneExerciseId` (derived).
- `POST /training/sessions` accepts `choices: {[planExerciseId]: exerciseId}`.
- Swap to an option uses that option's frozen targets.
- Plan-day update: a row on one of the slot's options is not "replaced"; alternatives and rotation
  pass through unchanged.
- Copy, post snapshot/copy (spec 036), page assistant tools: carry the fields.

## Web

- Plan editor: "Alternatives" on a plan exercise (add with the exercise picker, remove, reorder,
  own targets when the measure differs or when chosen), rotate/pick switch.
- Start: device chooses; pick slots ask in one sheet (registered prompt; callers ignore a cancel).
- Workout: chip "n of m" opening the options; picks swap.

## Tests

- Domain: rotation (next, wrap, skipped, unknown last), choice validation, validatePlan rules,
  plan-day update with options.
- Integration: plan with alternatives saved and read; start rotates across finished workouts;
  explicit choice honoured; invalid choice falls back; swap to an option takes its targets.
