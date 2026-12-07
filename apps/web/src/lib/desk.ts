import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * LP-265: shared desktop layout classes (`desk:` is a wide browser window, never the apps; see
 * tailwind.config.js). A full-screen phone page (the post composer, the food camera) becomes a
 * centered panel at desktop width; `!` because those pages place themselves with inline styles
 * that follow the phone's keyboard.
 */
export const DESK_PANEL =
  'desk:!inset-auto desk:!left-1/2 desk:!top-[4vh] desk:!h-[92vh] desk:!w-[min(640px,92vw)] desk:!-translate-x-1/2 desk:!transform desk:!translate-y-0 desk:rounded-3xl desk:border desk:border-border desk:shadow-2xl';

/** Whether the desktop layout is on now (the same test as the `desk:` variant). */
export function isDesktop(): boolean {
  if (typeof window === 'undefined') return false;
  const html = document.documentElement;
  return !html.hasAttribute('data-app') && !html.hasAttribute('data-native') && window.matchMedia('(min-width: 1024px)').matches;
}

/** Asks the desktop rail to become the menu (Menu has no page of its own on a desktop). */
export const RAIL_MENU_EVENT = 'lp:rail-menu';

let railMenuAsked = false;
/** Opens the rail as the menu, now or as soon as the rail mounts (it may come after the asker). */
export function openRailMenu(): void {
  railMenuAsked = true;
  window.dispatchEvent(new Event(RAIL_MENU_EVENT));
}
/** The rail's side: whether the menu was asked for before it was listening (and forget it). */
export function takeRailMenuRequest(): boolean {
  const asked = railMenuAsked;
  railMenuAsked = false;
  return asked;
}

/** `isDesktop()` as state, following the window's width. */
export function useIsDesktop(): boolean {
  const [desktop, setDesktop] = useState(false);
  useEffect(() => {
    const query = window.matchMedia('(min-width: 1024px)');
    const update = () => setDesktop(isDesktop());
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return desktop;
}

/**
 * LP-265: a sideways strip (the friends row) on a desktop has no scrollbar, so a mouse wheel's
 * up and down moves it sideways, until it reaches either end (then the page scrolls). A trackpad's
 * own sideways swipe is left alone. Returns a callback ref: the strip may appear after the first
 * render, and the listener follows it.
 */
export function useWheelSideways(): (el: HTMLElement | null) => void {
  const detach = useRef<(() => void) | null>(null);
  return useCallback((el: HTMLElement | null) => {
    detach.current?.();
    detach.current = null;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      if (!isDesktop() || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      const max = el.scrollWidth - el.clientWidth;
      if (max <= 0) return;
      const next = Math.min(max, Math.max(0, el.scrollLeft + event.deltaY));
      if (next === el.scrollLeft) return;
      event.preventDefault();
      el.scrollLeft = next;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    detach.current = () => el.removeEventListener('wheel', onWheel);
  }, []);
}
