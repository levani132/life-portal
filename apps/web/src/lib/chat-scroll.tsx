'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

/**
 * LP-107: where a chat is scrolled, kept as the distance from the newest message, whichever
 * element scrolls at the moment: the page, or the message list while the chat is pinned above
 * the keyboard (`useKeyboardFrame`). Measuring from the bottom is what survives every change a
 * chat goes through:
 *
 * - the keyboard opening or closing swaps the page for the list (and back), and iOS clamps the
 *   page's scroll on the way, which used to drop the reader somewhere far up the conversation;
 * - older messages loaded above leave the distance from the bottom unchanged;
 * - "to the newest" is distance 0, so the last card is never left under the sticky composer.
 *
 * The returned functions are stable, so a polling callback can use them.
 */
const NEAR_BOTTOM = 120;
/** How long the keyboard's animation keeps moving things after the frame switches. */
const SWITCH_MS = 700;

export function useChatScroll(framed: boolean, list: RefObject<HTMLDivElement | null>) {
  const fromBottom = useRef(0);
  const framedNow = useRef(framed);
  framedNow.current = framed;
  /** While the frame switches, the page's own scroll events are iOS's clamping, not the reader. */
  const quietUntil = useRef(0);
  const held = useRef<number | null>(null);

  const read = useCallback(() => {
    const el = framedNow.current ? list.current : null;
    if (el) return el.scrollHeight - el.scrollTop - el.clientHeight;
    return document.documentElement.scrollHeight - window.scrollY - window.innerHeight;
  }, [list]);
  const apply = useCallback(
    (distance: number) => {
      const el = framedNow.current ? list.current : null;
      if (el) el.scrollTop = el.scrollHeight - el.clientHeight - distance;
      else window.scrollTo({ top: document.documentElement.scrollHeight - window.innerHeight - distance });
      fromBottom.current = distance;
    },
    [list],
  );

  // The reader's own scrolling, on the page and in the pinned list.
  useEffect(() => {
    const onPage = () => {
      if (!framedNow.current && performance.now() > quietUntil.current) fromBottom.current = Math.max(0, read());
    };
    window.addEventListener('scroll', onPage, { passive: true });
    return () => window.removeEventListener('scroll', onPage);
  }, [read]);
  useEffect(() => {
    const el = list.current;
    if (!framed || !el) return;
    const onList = () => {
      if (performance.now() > quietUntil.current) fromBottom.current = Math.max(0, read());
    };
    el.addEventListener('scroll', onList, { passive: true });
    return () => el.removeEventListener('scroll', onList);
  }, [framed, list, read]);

  // The keyboard opened or closed: the same distance from the bottom, held while things move.
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const distance = fromBottom.current;
    quietUntil.current = performance.now() + SWITCH_MS;
    let id = 0;
    let stopped = false;
    const stop = () => {
      stopped = true;
    };
    window.addEventListener('touchstart', stop, { passive: true, once: true });
    const hold = () => {
      if (stopped) return;
      apply(distance);
      if (performance.now() < quietUntil.current) id = requestAnimationFrame(hold);
    };
    hold();
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener('touchstart', stop);
    };
  }, [framed, apply]);

  // Older messages prepended: `hold()` before the update keeps the reader where they were.
  useLayoutEffect(() => {
    if (held.current === null) return;
    apply(held.current);
    held.current = null;
  });

  const atBottom = useCallback(() => read() < NEAR_BOTTOM, [read]);
  const toBottom = useCallback(() => {
    apply(0);
    // Once more after the browser's own layout pass (fonts, a card that measured late).
    requestAnimationFrame(() => apply(0));
  }, [apply]);
  const hold = useCallback(() => {
    held.current = Math.max(0, read());
  }, [read]);
  return { atBottom, toBottom, hold };
}

/**
 * Loads the next older page when the reader scrolls near the top, instead of a button. Waits
 * until the chat has first been shown at its newest message, so opening a chat never pulls in
 * every page at once.
 */
export function OlderMessages({ hasMore, load, root }: { hasMore: boolean; load: () => Promise<void>; root: HTMLElement | null }) {
  const sentinel = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const loading = useRef(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setReady(true), 600);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    const el = sentinel.current;
    if (!hasMore || !ready || !el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting) || loading.current) return;
        loading.current = true;
        setBusy(true);
        void load().finally(() => {
          loading.current = false;
          setBusy(false);
        });
      },
      { root, rootMargin: '200px 0px 0px 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, ready, load, root]);
  if (!hasMore) return null;
  return (
    <div ref={sentinel} className="flex h-8 items-center justify-center text-xs text-ink-faint" aria-live="polite">
      {busy ? 'Loading earlier messages…' : ''}
    </div>
  );
}
