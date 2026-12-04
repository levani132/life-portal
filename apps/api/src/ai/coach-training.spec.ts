import { proposedTargets, setText } from './coach-training';

describe('the coach’s training helpers', () => {
  it('builds a proposed exercise’s targets like the plan editor stores them', () => {
    expect(proposedTargets({ sets: 3, reps: 6, repsMax: 10, seconds: 0, weightKg: 62.5 }, 'weight_reps')).toEqual([1, 2, 3].map(() => ({ type: 'working', reps: 6, repsMax: 10, weightGrams: 62_500 })));
    // No weight on a bodyweight exercise; a range only when its top is above its bottom.
    expect(proposedTargets({ sets: 2, reps: 12, repsMax: 8, seconds: 0, weightKg: 20 }, 'bodyweight_reps')).toEqual([1, 2].map(() => ({ type: 'working', reps: 12 })));
    // Timed exercises get seconds; nonsense sets are kept in 1 to 10.
    expect(proposedTargets({ sets: 40, reps: 0, repsMax: 0, seconds: 45, weightKg: 0 }, 'duration')).toHaveLength(10);
    expect(proposedTargets({ sets: 0, reps: 0, repsMax: 0, seconds: 45, weightKg: 0 }, 'duration')[0]).toEqual({ type: 'working', durationSeconds: 45 });
  });

  it('reads a set the way a person says it', () => {
    expect(setText({ reps: 8, weightGrams: 60_000, type: 'working' })).toBe('60 kg × 8');
    expect(setText({ reps: 12, type: 'warmup' })).toBe('12 reps (warmup)');
    expect(setText({ durationSeconds: 45, type: 'working' })).toBe('45 s');
    expect(setText({ distanceMeters: 2000, durationSeconds: 540, type: 'working' })).toBe('2000 m in 9 min');
  });
});
