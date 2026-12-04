import { chosenOption, lastDoneOption, nextOption, optionRest, optionTargets, slotOptions, type RotationSlot } from './training-rotation';

const bench = 'bench';
const press = 'press';
const incline = 'incline';
const slot: RotationSlot = {
  id: 'slot',
  exerciseId: bench,
  targets: [{ type: 'working', reps: 8 }],
  alternatives: [{ exerciseId: press }, { exerciseId: incline, targets: [{ type: 'working', reps: 12 }] }],
};

describe('spec 056: exercise rotation', () => {
  it('lists the slot first, then its alternatives in order', () => {
    expect(slotOptions(slot)).toEqual([bench, press, incline]);
    expect(slotOptions({ exerciseId: bench })).toEqual([bench]);
  });

  it('takes the option after the last one done, wrapping, and the first when nothing counts', () => {
    const options = slotOptions(slot);
    expect(nextOption(options, undefined)).toBe(bench);
    expect(nextOption(options, bench)).toBe(press);
    expect(nextOption(options, press)).toBe(incline);
    expect(nextOption(options, incline)).toBe(bench);
    expect(nextOption(options, 'removed-since')).toBe(bench);
  });

  it('honours a choice that is an option, and rotates otherwise; a plain slot is itself', () => {
    expect(chosenOption(slot, { choice: incline, lastDone: bench })).toBe(incline);
    expect(chosenOption(slot, { choice: 'not-an-option', lastDone: bench })).toBe(press);
    expect(chosenOption({ id: 'x', exerciseId: bench, targets: [] }, { choice: press, lastDone: bench })).toBe(bench);
  });

  it('last done: the newest workout with sets on one of the options; skips and outside swaps do not count', () => {
    const options = slotOptions(slot);
    expect(lastDoneOption(options, [])).toBeUndefined();
    expect(
      lastDoneOption(options, [
        { exerciseId: press, logged: false }, // skipped last time
        { exerciseId: 'dips', logged: true }, // swapped to something else
        { exerciseId: bench, logged: true },
      ]),
    ).toBe(bench);
  });

  it('an option is done with its own targets, else the slot’s', () => {
    expect(optionTargets(slot, bench)).toEqual([{ type: 'working', reps: 8 }]);
    expect(optionTargets(slot, press)).toEqual([{ type: 'working', reps: 8 }]);
    expect(optionTargets(slot, incline)).toEqual([{ type: 'working', reps: 12 }]);
  });

  it('an option rests its own time, else the slot\u2019s', () => {
    const timed: RotationSlot = { ...slot, restSeconds: 150, alternatives: [{ exerciseId: press, restSeconds: 90 }, { exerciseId: incline }] };
    expect(optionRest(timed, bench)).toBe(150);
    expect(optionRest(timed, press)).toBe(90);
    expect(optionRest(timed, incline)).toBe(150);
  });

  it('two options alternate every time sets are logged (SC-001)', () => {
    const two: RotationSlot = { id: 's', exerciseId: bench, targets: [], alternatives: [{ exerciseId: press }] };
    const history: { exerciseId: string; logged: boolean }[] = [];
    const done: string[] = [];
    for (let i = 0; i < 10; i++) {
      const pick = chosenOption(two, { lastDone: lastDoneOption(slotOptions(two), history) });
      done.push(pick);
      history.unshift({ exerciseId: pick, logged: true });
    }
    expect(done).toEqual([bench, press, bench, press, bench, press, bench, press, bench, press]);
  });
});
