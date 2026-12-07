import { screenNavFor } from './screen-nav';

describe('screen slides (LP-263)', () => {
  it('slides back on a plain back, and not when the system already drew the swipe', () => {
    expect(screenNavFor({}, Infinity)).toBe('back');
    expect(screenNavFor({ hasUAVisualTransition: true }, Infinity)).toBe('none');
    expect(screenNavFor({}, 200)).toBe('none');
    expect(screenNavFor({}, 5000)).toBe('back');
  });
});
