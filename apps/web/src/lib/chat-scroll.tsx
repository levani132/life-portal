'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

/**
 * LP-107/LP-110: where a chat's message list is scrolled, kept as the distance from the newest
 * message. The list is the only thing that scrolls in a chat (the chat is a fixed box, like the
 * post composer). Measuring from the bottom is what survives every change:
 *
 * - the keyboard opening or closing makes the list shorter or taller; the newest message stays
 *   just above the composer, like a native chat, instead of going under the keyboard;
 * - older messages loaded above leave the distance from the bottom unchanged (`hold()`);
 * - "to the newest" is distance 0.
 *
 * The returned functions are stable, so a polling callback can use them.
 */
const NEAR_BOTTOM = 120;

export function useChatScroll(list: RefObject<HTMLDivElement | null>) {
  const fromBottom = useRef(0);
  const held = useRef<number | null>(null);

  const read = useCallback(() => {
    const el = list.current;
    return el ? el.scrollHeight - el.scrollTop - el.clientHeight : 0;
  }, [list]);
  const apply = useCallback(
    (distance: number) => {
      const el = list.current;
      if (el) el.scrollTop = el.scrollHeight - el.clientHeight - distance;
      fromBottom.current = distance;
    },
    [list],
  );

  // The list's height the last time it was laid out at the kept distance.
  const height = useRef<number | null>(null);

  useEffect(() => {
    const el = list.current;
    if (!el) return;
    height.current ??= el.clientHeight;
    const onScroll = () => {
      // LP-328: a change of the list's size (the composer growing a line, the keyboard) fires a
      // scroll event before the ResizeObserver runs. Recording that distance moved the anchor:
      // the composer covered the last line instead of pushing it up. Only a scroll at the size
      // the distance was kept for is the reader's own.
      if (el.clientHeight !== height.current) return;
      fromBottom.current = Math.max(0, read());
    };
    // The list changed size (the keyboard, the composer growing): same distance from the bottom.
    const resized = new ResizeObserver(() => {
      height.current = el.clientHeight;
      apply(fromBottom.current);
    });
    el.addEventListener('scroll', onScroll, { passive: true });
    resized.observe(el);
    return () => {
      el.removeEventListener('scroll', onScroll);
      resized.disconnect();
    };
  });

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
