'use client';

import clsx from 'clsx';
import { useEffect, useRef, useState } from 'react';
import { nextOption } from '@life-portal/shared-domain';
import { Modal } from '../ui';
import { setStartPickPrompt, type PickSlot } from '../../lib/training-offline';

/**
 * Spec 056: "pick when starting". Starting a plan day with such slots opens one sheet asking for
 * each slot's exercise, the next in rotation chosen already and "last time" beside the one done
 * last. Start opens the workout with the choices; closing the sheet starts nothing. Mounted once,
 * by the app shell: `trainingWrites.start` asks it through `setStartPickPrompt`.
 */
export function StartPickHost() {
  const [asking, setAsking] = useState<PickSlot[] | null>(null);
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const answer = useRef<((choices: Record<string, string> | null) => void) | null>(null);

  useEffect(() => {
    setStartPickPrompt(
      (slots) =>
        new Promise((resolve) => {
          answer.current?.(null);
          answer.current = resolve;
          setChosen(
            Object.fromEntries(
              slots.map((slot) => [
                slot.id,
                nextOption(
                  slot.options.map((option) => option.exerciseId),
                  slot.lastDoneExerciseId,
                ),
              ]),
            ),
          );
          setAsking(slots);
        }),
    );
    return () => setStartPickPrompt(null);
  }, []);

  const finish = (choices: Record<string, string> | null) => {
    answer.current?.(choices);
    answer.current = null;
    setAsking(null);
  };

  return (
    <Modal
      open={!!asking}
      onClose={() => finish(null)}
      title="Today’s exercises"
      submitLabel="Start"
      onSubmit={(event) => {
        event.preventDefault();
        finish(chosen);
      }}
    >
      <div className="space-y-4">
        {asking?.map((slot) => (
          <fieldset key={slot.id} className="space-y-1.5">
            <legend className="sr-only">Choose one</legend>
            {slot.options.map((option) => {
              const selected = chosen[slot.id] === option.exerciseId;
              return (
                <button
                  key={option.exerciseId}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  data-press
                  onClick={() => setChosen((current) => ({ ...current, [slot.id]: option.exerciseId }))}
                  className={clsx(
                    'flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-sm',
                    selected ? 'border-accent-solid bg-accent-solid/10 font-semibold' : 'border-border',
                  )}
                >
                  <span className="truncate">{option.name}</span>
                  {slot.lastDoneExerciseId === option.exerciseId && <span className="shrink-0 text-xs font-normal text-ink-faint">last time</span>}
                </button>
              );
            })}
          </fieldset>
        ))}
      </div>
    </Modal>
  );
}
