'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';

/** Whether a drag that starts on `target` has something inside the chat to scroll. */
function scrollsInside(target: EventTarget | null): boolean {
  for (let el = target instanceof Element ? target : null; el && el !== document.body; el = el.parentElement) {
    const { overflowY } = getComputedStyle(el);
    if ((overflowY === 'auto' || overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 1) return true;
  }
  return false;
}

/** How far a finger moves down on the composer before the keyboard goes away, in CSS px. */
const SWIPE_TO_CLOSE = 40;

/** How long the keyboard's own animation may keep moving the visible area after an event. */
const SETTLE_MS = 700;

/**
 * LP-106: what the last measurement used, for the diagnostic (`lib/keyboard-debug.tsx`).
 * `real` is the offset read from the probe; `reported` what `visualViewport` said.
 */
export const keyboardFrameState = { tallest: 0, reported: 0, real: 0, visualRects: false, open: false };

/**
 * An invisible element pinned to the top of the page. iOS gives a fixed element's position
 * relative to what is on screen, so the probe's top is minus how far the visible area has really
 * moved down the page, even while `visualViewport.offsetTop` still reports an old value (the gap
 * under the composer, LP-106: iOS's own value was 165 when right, and stale by about 110 when not).
 */
let probe: HTMLElement | null = null;
function probeTop(): number {
  if (!probe || !probe.isConnected) {
    probe = document.createElement('div');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;visibility:hidden;pointer-events:none';
    document.body.appendChild(probe);
  }
  return probe.getBoundingClientRect().top;
}

/** About how long iOS's keyboard takes to slide, and a curve like its own. */
const KEYBOARD_MS = 300;
const KEYBOARD_CURVE = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const editing = () => {
  const el = document.activeElement as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
};

/**
 * A chat while the on-screen keyboard is up. iOS does not shrink the page for the keyboard: it
 * pans what is visible inside it, so a full-height chat is left half off screen with blank space
 * around the composer. While a field has focus and the visible area is clearly shorter than the
 * window (the keyboard is up), the chat is pinned to exactly the visible area instead: header at
 * the top, messages scrolling in between, composer right on the keyboard. `null` the rest of the
 * time, when the chat scrolls with the page as usual.
 *
 * While pinned, a drag that starts where nothing scrolls (the composer, the header) must not pan
 * the page: iOS would move the visible area, the frame would chase it a frame late, and the chat
 * shakes and snaps back. Such drags are cancelled, and one that goes down far enough closes the
 * keyboard; the message list (and a long message in the composer) still scroll. The listener is non-passive and registered at mount, because a browser
 * that finds no cancellable listener when the touch starts hands the gesture to the compositor.
 */
export function useKeyboardFrame(): CSSProperties | null {
  const [frame, setFrame] = useState<{ top: number; height: number } | null>(null);
  const pinned = useRef(false);
  pinned.current = frame !== null;
  useEffect(() => {
    let startY: number | null = null;
    const start = (event: TouchEvent) => {
      startY = pinned.current && !scrollsInside(event.target) ? (event.touches[0]?.clientY ?? null) : null;
    };
    const hold = (event: TouchEvent) => {
      if (!pinned.current || scrollsInside(event.target)) return;
      if (event.cancelable) event.preventDefault();
      // LP-104: a swipe down on the composer or header puts the keyboard away, like native chats.
      const y = event.touches[0]?.clientY;
      if (startY !== null && y !== undefined && y - startY > SWIPE_TO_CLOSE) {
        startY = null;
        (document.activeElement as HTMLElement | null)?.blur();
      }
    };
    document.addEventListener('touchstart', start, { passive: true });
    document.addEventListener('touchmove', hold, { passive: false });
    return () => {
      document.removeEventListener('touchstart', start);
      document.removeEventListener('touchmove', hold);
    };
  }, []);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const state = keyboardFrameState;
    // LP-109: iOS reports the keyboard's final size as soon as it starts to slide, so the frame
    // would snap to it while the keyboard is still moving. Instead it opens at the full height
    // and shrinks with the keyboard (a CSS transition), and on closing grows back to the full
    // height before it lets go of the chat.
    let wasOpen = false;
    let closing = 0;
    const measure = () => {
      // iOS shrinks innerHeight while the keyboard is up (956 to 729 on the owner's phone), so the
      // keyboard is judged against the tallest the window has been, not its current height.
      state.tallest = Math.max(state.tallest, window.innerHeight, document.documentElement.clientHeight);
      const open = editing() && state.tallest - viewport.height > 120;
      state.open = open;
      state.reported = viewport.offsetTop;
      const probed = -probeTop();
      // Which way this browser measures is learnt once, from a moment the two agree (iOS: a probe
      // at the page's top reads minus the offset). Elsewhere the reported offset is used as is.
      if (!state.visualRects && viewport.offsetTop > 20 && Math.abs(probed - viewport.offsetTop) < 2) state.visualRects = true;
      state.real = state.visualRects ? probed : viewport.offsetTop;
      const top = Math.round(state.real);
      if (!open) {
        if (wasOpen) {
          wasOpen = false;
          window.clearTimeout(closing);
          closing = window.setTimeout(() => setFrame(null), KEYBOARD_MS);
        }
        // While closing, the frame follows the screen at its full height.
        setFrame((now) => (now && closing ? { top, height: Math.round(viewport.height) } : null));
        return;
      }
      window.clearTimeout(closing);
      closing = 0;
      // Opening: one frame at the full height first, so the next one has something to shrink from.
      const height = wasOpen ? Math.round(viewport.height) : state.tallest;
      wasOpen = true;
      const next = { top, height };
      setFrame((now) => (now?.top === next.top && now?.height === next.height ? now : next));
    };
    // LP-105: iOS animates the page into place as the keyboard opens, and its events can fire
    // mid-way, leaving the chat measured short (a gap under the composer, the header off screen)
    // until something else fires. So after any event it is measured again every frame until the
    // animation is surely over.
    let frameId = 0;
    let until = 0;
    const settle = () => {
      measure();
      frameId = performance.now() < until ? requestAnimationFrame(settle) : 0;
    };
    const update = () => {
      until = performance.now() + SETTLE_MS;
      if (!frameId) settle();
    };
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('focusin', update);
    window.addEventListener('focusout', update);
    return () => {
      window.clearTimeout(closing);
      cancelAnimationFrame(frameId);
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
      window.removeEventListener('scroll', update);
      window.removeEventListener('focusin', update);
      window.removeEventListener('focusout', update);
    };
  }, []);
  return frame ? { position: 'fixed', left: 0, right: 0, top: frame.top, height: frame.height, zIndex: 45, transition: reducedMotion() ? undefined : `height ${KEYBOARD_MS}ms ${KEYBOARD_CURVE}` } : null;
}
