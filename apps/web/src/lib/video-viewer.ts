/**
 * LP-358: moving through a creator's videos in the viewer, pure so it is tested on its own. The
 * order is the list's order on the page; there is no wrapping round at either end.
 */

/** The index `delta` steps from `index`, or undefined past either end. */
export function stepIndex(index: number, delta: -1 | 1, length: number): number | undefined {
  const next = index + delta;
  return next >= 0 && next < length ? next : undefined;
}

/** How far a finger must travel sideways, in px, to count as a swipe. */
export const SWIPE_MIN_PX = 60;

/**
 * A finished touch as a step: a mostly sideways move of at least `SWIPE_MIN_PX` is the next video
 * (leftwards) or the previous one (rightwards); anything else is not a swipe.
 */
export function swipeStep(dx: number, dy: number): -1 | 1 | undefined {
  if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return undefined;
  return dx < 0 ? 1 : -1;
}

/** "12%" of a step: `part` of `whole`, or a dash when there is nothing to divide by. */
export function stepShare(part: number, whole: number): string {
  return whole > 0 ? `${Math.round((part / whole) * 100)}%` : '–';
}
