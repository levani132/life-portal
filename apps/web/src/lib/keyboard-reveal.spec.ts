import { revealBy } from './keyboard-reveal';

const visible = { top: 0, bottom: 500 };

it('scrolls a covered field just above the keyboard, and leaves a visible one', () => {
  expect(revealBy({ top: 100, bottom: 140 }, visible)).toBe(0);
  expect(revealBy({ top: 600, bottom: 640 }, visible)).toBe(156);
  // A tall field: its top stays in view.
  expect(revealBy({ top: 300, bottom: 900 }, visible)).toBe(284);
  // Above the top: down into view.
  expect(revealBy({ top: -50, bottom: -10 }, visible)).toBe(-66);
});
