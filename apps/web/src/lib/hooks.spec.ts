import { answerOf } from './hooks';

describe('answerOf (LP-324)', () => {
  it('turns an empty answer into null, so the kept copy is not drawn in its place', () => {
    expect(answerOf(undefined)).toBeNull();
  });

  it('keeps every other answer as it is', () => {
    const session = { id: 's1', status: 'open' };
    expect(answerOf(session)).toBe(session);
    expect(answerOf(null)).toBeNull();
    expect(answerOf(0)).toBe(0);
  });
});
