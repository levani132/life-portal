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
const EDGE = 24;
/** How far right a finger from the edge must travel to be the system's back swipe. */
const SWIPE_TRAVEL = 30;
const SWIPE_WINDOW_MS = 1500;

export type ScreenNav = 'forward' | 'back' | 'none';

export function screenNavFor(popstate: { hasUAVisualTransition?: boolean }, edgeTouchAgoMs: number): ScreenNav {
  return popstate.hasUAVisualTransition || edgeTouchAgoMs < SWIPE_WINDOW_MS ? 'none' : 'back';
}

export function startScreenNav(): () => void {
  const root = document.documentElement;
  let edgeTouchAt = -Infinity;
  let edgeStart: number | null = null;
  root.dataset.nav = 'forward';
  const byTarget = (target: EventTarget | null) => {
    const marked = target instanceof Element ? target.closest<HTMLElement>('[data-nav]') : null;
    const value = marked?.dataset.nav;
    root.dataset.nav = value === 'back' || value === 'none' ? value : 'forward';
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
  return () => {
    window.removeEventListener('pointerdown', onPointer, { capture: true });
    window.removeEventListener('touchstart', onTouch, { capture: true });
    window.removeEventListener('touchmove', onMove, { capture: true });
    window.removeEventListener('popstate', onPop, { capture: true });
  };
}

/** Sets the direction for a navigation that no tap on the page starts (a native button). */
export function setScreenNav(nav: ScreenNav): void {
  document.documentElement.dataset.nav = nav;
}

let committed: (() => void) | null = null;

/** The shell calls this once a new screen is on the page: the slide may start. */
export function screenCommitted(): void {
  committed?.();
  committed = null;
}

/**
 * Back one screen, sliding: the screen on view is captured first, then the history goes back,
 * and the browser animates from that picture to the screen before (`html[data-nav=back]`).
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
  // React leaves finished animations on the last transition's root layer; a new transition would
  // inherit them and draw the root picture hidden.
  for (const animation of document.getAnimations()) {
    if ((animation.effect as KeyframeEffect | null)?.pseudoElement?.startsWith('::view-transition')) animation.cancel();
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
