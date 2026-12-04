import type { Measure, PlanAlternativeInput, PlanRotation, PlanTarget } from '@life-portal/shared-types';

/**
 * Spec 056: a plan slot with alternatives. Pure: which option a start uses, from the slot and the
 * option last done on it (derived from finished workouts by the caller, never stored).
 */
export interface RotationSlot {
  id: string;
  exerciseId: string;
  targets: PlanTarget[];
  restSeconds?: number;
  alternatives?: readonly PlanAlternativeInput[];
  rotation?: PlanRotation;
}

/** The slot's options in order: its own exercise first, then the alternatives. */
export function slotOptions(slot: Pick<RotationSlot, 'exerciseId' | 'alternatives'>): string[] {
  return [slot.exerciseId, ...(slot.alternatives ?? []).map((alternative) => alternative.exerciseId)];
}

export const hasAlternatives = (slot: Pick<RotationSlot, 'alternatives'>) => (slot.alternatives?.length ?? 0) > 0;

/**
 * The option after the one last done, wrapping round. With nothing done yet, or when what was done
 * is no longer an option, the first.
 */
export function nextOption(options: readonly string[], lastDone: string | undefined): string {
  const at = lastDone === undefined ? -1 : options.indexOf(lastDone);
  return options[at < 0 ? 0 : (at + 1) % options.length] as string;
}

/**
 * The exercise a start uses for this slot: a choice the person made (when it is one of the
 * options), otherwise the rotation. A slot without alternatives is its own exercise.
 */
export function chosenOption(slot: RotationSlot, input: { choice?: string; lastDone?: string }): string {
  const options = slotOptions(slot);
  if (options.length === 1) return slot.exerciseId;
  if (input.choice && options.includes(input.choice)) return input.choice;
  return nextOption(options, input.lastDone);
}

/** The targets an option is done with: its own, or the slot's. */
export function optionTargets(slot: RotationSlot, exerciseId: string): PlanTarget[] {
  if (exerciseId === slot.exerciseId) return slot.targets;
  const own = slot.alternatives?.find((alternative) => alternative.exerciseId === exerciseId)?.targets;
  return own?.length ? own : slot.targets;
}

/** The rest after a set of an option: its own, or the slot's. */
export function optionRest(slot: RotationSlot, exerciseId: string): number | undefined {
  if (exerciseId === slot.exerciseId) return slot.restSeconds;
  return slot.alternatives?.find((alternative) => alternative.exerciseId === exerciseId)?.restSeconds ?? slot.restSeconds;
}

/** Whether an option needs its own targets: the slot's do not fit another measure. */
export function needsOwnTargets(slotMeasure: Measure | undefined, optionMeasure: Measure | undefined): boolean {
  return slotMeasure !== undefined && optionMeasure !== undefined && slotMeasure !== optionMeasure;
}

/**
 * The option last done on a slot, from workouts newest first: the first one in which sets were
 * logged on one of the slot's options. Skipped or empty slots, and exercises that are not options
 * (a swap to something else), do not count.
 */
export function lastDoneOption(
  options: readonly string[],
  history: readonly { exerciseId: string; logged: boolean }[],
): string | undefined {
  return history.find((row) => row.logged && options.includes(row.exerciseId))?.exerciseId;
}
