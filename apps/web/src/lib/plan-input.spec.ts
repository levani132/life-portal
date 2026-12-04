import type { PlanDetail } from '@life-portal/shared-types';
import { planInputOf } from './training-workout';

describe('planInputOf (spec 056)', () => {
  it('sends a slot’s alternatives and rotation back, so saving something else keeps them', () => {
    const plan: PlanDetail = {
      id: 'p',
      name: 'PPL',
      isOwn: true,
      archived: false,
      workouts: [
        {
          id: 'w',
          revision: 2,
          name: 'Push',
          isNext: true,
          exercises: [
            {
              id: 's',
              exerciseId: 'bench',
              exercise: { name: 'Bench', measure: 'weight_reps', equipmentType: 'barbell', archived: false },
              targets: [{ type: 'working', reps: 8 }],
              alternatives: [{ exerciseId: 'press', exercise: { name: 'Press', measure: 'weight_reps', equipmentType: 'machine', archived: false } }],
              rotation: 'pick',
              lastDoneExerciseId: 'bench',
            },
          ],
        },
      ],
    };
    expect(planInputOf(plan).workouts[0].exercises[0]).toEqual({
      id: 's',
      exerciseId: 'bench',
      targets: [{ type: 'working', reps: 8 }],
      alternatives: [{ exerciseId: 'press' }],
      rotation: 'pick',
    });
  });
});
