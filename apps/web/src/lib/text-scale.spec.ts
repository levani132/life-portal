import { cappedScale, MAX_SCALE, MIN_SCALE } from './text-scale';

it('follows the phone within what the screens were checked at', () => {
  expect(cappedScale(1)).toBe(1);
  expect(cappedScale(1.15)).toBe(1.15);
  expect(cappedScale(3.1)).toBe(MAX_SCALE);
  expect(cappedScale(0.5)).toBe(MIN_SCALE);
  expect(cappedScale(Number.NaN)).toBe(1);
  expect(cappedScale(0)).toBe(1);
});
