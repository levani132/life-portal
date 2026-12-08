'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { refreshAll } from '../lib/hooks';
import { haptic } from '../lib/haptics';

/** How far the content must be pulled (after damping) before release refreshes. */
const ARM_AT = 64;
/** The content never follows the finger further than this. */
const MAX_PULL = 110;
/** How much of the finger's movement the content follows — the elastic feel. */
const DAMPING = 0.45;
/** Where the content rests, spinner turning, while the refresh runs. */
const HOLD_AT = 52;
/** Movement below this is a tap or a tremor, not a gesture. */
const INTENT = 8;
const RING_CIRCUMFERENCE = 2 * Math.PI * 9;

/** Sent when a refresh starts, by the gesture or by double-tapping Home (LP-137). */
export const REFRESH_EVENT = 'lp:refresh';
/** Asks for a refresh as if pulled: the Home tab's double tap. */
export const REQUEST_REFRESH_EVENT = 'lp:refresh-request';

export function requestRefresh() {
  window.dispatchEvent(new Event(REQUEST_REFRESH_EVENT));
}

/**
 * Pull-to-refresh requires a fresh downward drag that starts at the top, followed by release
 * beyond the threshold. Scrolling or momentum reaching the top never starts a refresh.
 *
 * Everything is data the server owns, so "refresh" means revalidating the cache, never reloading
 * the document.
 *
 * Two touch-handling details matter (the same traps `sortable-grid` documents):
 * - The `touchmove` listener is registered **non-passive at mount**, because a browser that finds
 *   no cancellable listener at `touchstart` hands the gesture to the compositor and our
 *   `preventDefault` — which is what keeps iOS's own rubber band from fighting the pull — is
 *   silently ignored.
 * - A gesture already claimed by someone else (`defaultPrevented`, e.g. a card being dragged on
 *   the dashboard) is never also a pull.
 */
export function PullToRefresh({
  children,
  enabled = true,
}: {
  children: ReactNode;
  /** Off where the page owns its own scroll (a conversation). The tree stays the same. */
  enabled?: boolean;
}) {
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const gesture = useRef({
    startX: 0,
    startY: 0,
    tracking: false,
    pulling: false,
    armed: false,
  });
  const refreshingRef = useRef(false);

  useEffect(() => {
    const g = gesture.current;

    const beginRefresh = () => {
      if (refreshingRef.current) return;
      // LP-137: a feed starts again from its first page (and keeps only that on the phone).
      window.dispatchEvent(new Event(REFRESH_EVENT));
      refreshingRef.current = true;
      setRefreshing(true);
      setPull(HOLD_AT);
      void refreshAll().finally(() => {
        refreshingRef.current = false;
        setRefreshing(false);
        setPull(0);
      });
    };

    const onTouchStart = (event: TouchEvent) => {
      g.tracking = false;
      g.pulling = false;
      g.armed = false;
      if (refreshingRef.current) return;
      setPull(0);
      if (!enabledRef.current) return;
      if (window.scrollY > 0) return;
      if (event.touches.length !== 1) return;
      // A touch inside something with its own vertical scrollbar — a sheet, a modal list —
      // belongs to that scroller, even when the page behind it sits at the top.
      if (ownsItsOwnScroll(event.target)) return;
      g.tracking = true;
      g.startX = event.touches[0].clientX;
      g.startY = event.touches[0].clientY;
    };

    const onTouchMove = (event: TouchEvent) => {
      if (!g.tracking) return;
      if (event.defaultPrevented || event.touches.length !== 1) {
        cancelGesture();
        return;
      }
      const x = event.touches[0].clientX;
      const y = event.touches[0].clientY;

      if (!g.pulling) {
        if (window.scrollY > 0) {
          cancelGesture();
          return;
        }
        const dx = x - g.startX;
        const dy = y - g.startY;
        // Once this is an ordinary scroll or sideways swipe, it cannot turn into a pull.
        if (
          dy < -INTENT ||
          (Math.abs(dx) > INTENT && Math.abs(dx) > Math.abs(dy))
        ) {
          cancelGesture();
          return;
        }
        if (dy < INTENT) return;
        g.pulling = true;
      }

      // The non-passive registration below exists for exactly this call.
      event.preventDefault();

      const damped = Math.min(MAX_PULL, Math.max(0, (y - g.startY) * DAMPING));
      setPull(damped);

      const armed = damped >= ARM_AT;
      // One tick on crossing the threshold, like the feed apps — not a buzz per pixel.
      if (armed && !g.armed) haptic('select');
      g.armed = armed;
    };

    const cancelGesture = () => {
      g.tracking = false;
      g.pulling = false;
      g.armed = false;
      if (!refreshingRef.current) setPull(0);
    };

    const onTouchEnd = (event: TouchEvent) => {
      if (event.touches.length !== 0) {
        cancelGesture();
        return;
      }
      if (!g.pulling) {
        g.tracking = false;
        return;
      }
      g.tracking = false;
      g.pulling = false;

      if (!g.armed) {
        setPull(0);
        return;
      }
      g.armed = false;
      beginRefresh();
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd);
    window.addEventListener('touchcancel', cancelGesture);
    window.addEventListener(REQUEST_REFRESH_EVENT, beginRefresh);
    return () => {
      window.removeEventListener(REQUEST_REFRESH_EVENT, beginRefresh);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', cancelGesture);
    };
  }, []);

  const progress = Math.min(1, pull / ARM_AT);

  return (
    <div className="relative">
      <div
        aria-hidden
        // Above the content: while it is pulled, the content is positioned and would otherwise
        // cover the ring, and a wallpaper band (Home) fills that space.
        className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center justify-center overflow-hidden"
        style={{ height: pull, opacity: refreshing ? 1 : progress }}
      >
        <RefreshRing progress={progress} spinning={refreshing} />
      </div>
      <div
        // Moved by `top`, never by a transform (LP-271): a transformed ancestor is where iOS stops
        // looking for what a card's backdrop blur shows, so while the page was pulled (and while it
        // sprang back) every glass card over a wallpaper lost its blur and went see-through.
        className="relative"
        style={{
          top: pull,
          // Follows the finger raw; springs back through a transition once it lets go.
          transition: gesture.current.pulling ? 'none' : 'top 300ms cubic-bezier(0.4, 0, 0.2, 1)',
        }}
      >
        {children}
      </div>
    </div>
  );
}

/**
 * The indicator: an arc that fills and rotates with the pull — full circle exactly at the
 * threshold, so the drawing itself says when to let go — then spins while the refresh runs.
 */
function RefreshRing({
  progress,
  spinning,
}: {
  progress: number;
  spinning: boolean;
}) {
  return (
    <svg
      width="28"
      height="28"
      viewBox="0 0 24 24"
      focusable="false"
      className={spinning ? 'animate-spin' : undefined}
      style={
        spinning
          ? undefined
          : { transform: `rotate(${progress * 270 - 90}deg)` }
      }
    >
      <circle
        cx="12"
        cy="12"
        r="9"
        fill="none"
        stroke="rgb(var(--border))"
        strokeWidth="2.5"
      />
      <circle
        cx="12"
        cy="12"
        r="9"
        fill="none"
        stroke="rgb(var(--info))"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeDasharray={`${RING_CIRCUMFERENCE}`}
        strokeDashoffset={
          RING_CIRCUMFERENCE * (1 - (spinning ? 0.3 : progress))
        }
      />
    </svg>
  );
}

/** Walks from the touch target to the body looking for an element that scrolls vertically. */
function ownsItsOwnScroll(start: EventTarget | null): boolean {
  let node = start instanceof Element ? start : null;
  while (node && node !== document.body) {
    if (node.scrollHeight > node.clientHeight) {
      const overflowY = getComputedStyle(node).overflowY;
      if (overflowY === 'auto' || overflowY === 'scroll') return true;
    }
    node = node.parentElement;
  }
  return false;
}
