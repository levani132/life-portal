import { stepIndex, stepShare, swipeStep } from './video-viewer';

describe('the creator video viewer (LP-358)', () => {
  it('moves through the list in its order, without wrapping', () => {
    expect(stepIndex(0, 1, 3)).toBe(1);
    expect(stepIndex(2, -1, 3)).toBe(1);
    expect(stepIndex(2, 1, 3)).toBeUndefined();
    expect(stepIndex(0, -1, 3)).toBeUndefined();
    expect(stepIndex(0, 1, 1)).toBeUndefined();
  });
  it('treats a mostly sideways move as a swipe: leftwards is next, rightwards previous', () => {
    expect(swipeStep(-80, 10)).toBe(1);
    expect(swipeStep(90, -20)).toBe(-1);
    expect(swipeStep(-40, 0)).toBeUndefined();
    expect(swipeStep(-80, 70)).toBeUndefined();
    expect(swipeStep(0, -200)).toBeUndefined();
  });
  it('shows a step’s conversion', () => {
    expect(stepShare(1, 4)).toBe('25%');
    expect(stepShare(3, 0)).toBe('–');
  });
});
