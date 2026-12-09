/**
 * LP-263: which way the next screen change goes, for the slide (`global.css`, "Screen slides").
 * React runs the browser's view transition for a navigation (`<ViewTransition>` around the screen
 * in `PortalShell`); this only says which direction to draw it, on `<html data-nav>`:
 *
 * - `forward`: anything a tap starts (a link, a card, a notification) slides the new screen in
 *   from the right over the one before.
 * - `back`: the back button (or the browser's), which slides the screen out to the right.
 * - `none`: a back the system already animated: Safari's and the iPhone app's edge swipe draw
 *   their own slide, so ours would play it twice. Safari says so (`hasUAVisualTransition`); the
 *   app's swipe is known by a finger that started at the left edge and moved right just before
 *   (a tap on the back button, close to the edge too, does not move).
 *
 * A tap decides by what it presses: `[data-nav]` on it (or an ancestor) wins, so the tab bar says
 * `none` (switching tabs is instant, as on iOS) and the chat's "Back to messages" link says `back`.
 * `goBack()` is the back arrow's: it starts the transition itself, because React finishes a
 * `popstate` synchronously and so never animates one.
 *
 * Nothing is moved here: the browser animates pictures of the two screens, so no tab or screen
 * ever carries a transform, and fixed layers (modals, the keyboard frame) stay where they are.
 */

import { resetGlass } from './glass-reset';
const EDGE = 24;
/** How far right a finger from the edge must travel to be the system's back swipe. */
const SWIPE_TRAVEL = 30;
const SWIPE_WINDOW_MS = 1500;

export type ScreenNav = 'forward' | 'back' | 'none';

export function screenNavFor(popstate: { hasUAVisualTransition?: boolean }, edgeTouchAgoMs: number): ScreenNav {
  return popstate.hasUAVisualTransition || edgeTouchAgoMs < SWIPE_WINDOW_MS ? 'none' : 'back';
}

/** How long a press keeps the open tab named for a slide: past any navigation it starts. */
const SLIDING_MS = 1500;
let slidingTimer: number | undefined;

/** Names the open tab for the slide that is about to start (`html[data-sliding]`), for a moment. */
function markSliding(): void {
  const root = document.documentElement;
  root.dataset.sliding = '';
  window.clearTimeout(slidingTimer);
  slidingTimer = window.setTimeout(() => {
    delete root.dataset.sliding;
    root.dataset.nav = 'forward';
  }, SLIDING_MS);
}

/**
 * React leaves finished animations on the last transition's layers; a new transition would
 * inherit them (the root picture drew hidden). Cleared before every one, React's own too.
 */
function clearLeftovers(): void {
  for (const animation of document.getAnimations()) {
    if ((animation.effect as KeyframeEffect | null)?.pseudoElement?.startsWith('::view-transition')) animation.cancel();
  }
}

export function startScreenNav(): () => void {
  const root = document.documentElement;
  let edgeTouchAt = -Infinity;
  let edgeStart: number | null = null;
  root.dataset.nav = 'forward';
  // Every transition, React's included, starts clear of the last one's leftovers.
  const doc = document as unknown as { startViewTransition?: (...args: unknown[]) => unknown };
  const original = doc.startViewTransition;
  if (original) {
    let running = 0;
    const ended = () => {
      running = Math.max(0, running - 1);
      if (running === 0) delete root.dataset.transitioning;
      // LP-271: the screen that slid in gets its glass blur drawn afresh once it is the real page.
      resetGlass();
    };
    doc.startViewTransition = function (this: unknown, ...args: unknown[]) {
      clearLeftovers();
      // LP-301: set before the old screen is captured, and only for a transition that really
      // runs, so a tab tap or a link that goes nowhere never changes the tab bar.
      root.dataset.transitioning = '';
      running += 1;
      let transition: { finished?: Promise<unknown> } | undefined;
      try {
        transition = original.apply(this, args) as { finished?: Promise<unknown> } | undefined;
      } catch (error) {
        ended();
        throw error;
      }
      if (transition?.finished) transition.finished.then(ended, ended);
      else ended();
      return transition;
    };
  }
  const byTarget = (target: EventTarget | null) => {
    const element = target instanceof Element ? target : null;
    // `<html>` carries the direction itself, so it never counts as the pressed element's mark.
    const marked = element?.closest<HTMLElement>('[data-nav]:not(html)');
    const value = marked?.dataset.nav;
    root.dataset.nav = value === 'back' || value === 'none' ? value : 'forward';
    // Only a press that may navigate names the tab: a link, or anything marked.
    if (element?.closest('a[href], [data-nav]:not(html)')) markSliding();
  };
  const onPointer = (event: PointerEvent) => byTarget(event.target);
  const onTouch = (event: TouchEvent) => {
    const first = event.touches[0];
    edgeStart = first && first.clientX < EDGE ? first.clientX : null;
    byTarget(event.target);
  };
  const onMove = (event: TouchEvent) => {
    const first = event.touches[0];
    if (edgeStart !== null && first && first.clientX - edgeStart > SWIPE_TRAVEL) edgeTouchAt = performance.now();
  };
  const onPop = (event: PopStateEvent) => {
    root.dataset.nav = screenNavFor(event as PopStateEvent & { hasUAVisualTransition?: boolean }, performance.now() - edgeTouchAt);
  };
  window.addEventListener('pointerdown', onPointer, { capture: true, passive: true });
  window.addEventListener('touchstart', onTouch, { capture: true, passive: true });
  window.addEventListener('touchmove', onMove, { capture: true, passive: true });
  window.addEventListener('popstate', onPop, { capture: true });
  // LP-271: coming back to the app is also a screen coming back (see `lib/glass-reset.ts`).
  const onVisible = () => {
    if (document.visibilityState === 'visible') resetGlass();
  };
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('pageshow', resetGlass);
  return () => {
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('pageshow', resetGlass);
    if (original) doc.startViewTransition = original;
    window.removeEventListener('pointerdown', onPointer, { capture: true });
    window.removeEventListener('touchstart', onTouch, { capture: true });
    window.removeEventListener('touchmove', onMove, { capture: true });
    window.removeEventListener('popstate', onPop, { capture: true });
  };
}

/** Sets the direction for a navigation that no tap on the page starts (a native button). */
export function setScreenNav(nav: ScreenNav): void {
  document.documentElement.dataset.nav = nav;
  markSliding();
}

let committed: (() => void) | null = null;

/** The shell calls this once a new screen is on the page: the slide may start. */
export function screenCommitted(): void {
  committed?.();
  committed = null;
}

/**
 * Back one screen, sliding: the screen on view is named as the one leaving and captured, then the
 * history goes back, and the browser animates to the screen before (`html[data-nav=back]`).
 * Without view transitions, or with Reduce Motion, it simply goes back.
 */
export function goBack(): void {
  setScreenNav('back');
  const doc = document as Document & { startViewTransition?: (update: () => Promise<void>) => unknown };
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  if (!doc.startViewTransition || reduced) {
    window.history.back();
    return;
  }
  // React names the screen only in its own transitions; this one is ours.
  const leaving = document.querySelector<HTMLElement>('[data-screen]');
  if (leaving) {
    leaving.style.setProperty('view-transition-name', 'screen-leaving');
    leaving.style.setProperty('view-transition-class', 'screen-out');
  }
  doc.startViewTransition(
    () =>
      new Promise<void>((resolve) => {
        committed = resolve;
        window.history.back();
        // Never hold the screen frozen: a back that changes nothing ends the slide anyway.
        window.setTimeout(resolve, 800);
      }),
  );
}
