'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { onNativeKeyboard, visibleArea } from './native-keyboard';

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

/** The tallest the window has been: iOS shrinks innerHeight while the keyboard is up. */
let tallest = 0;

/**
 * LP-110: a chat is laid out like the post composer: always a fixed box exactly the size of what
 * is visible, header at the top, messages scrolling inside, composer at the bottom. The keyboard
 * only makes the box shorter, so the header never moves and the composer rides the keyboard.
 * (Before, the chat scrolled with the page and was pinned only while the keyboard was up; every
 * switch between the two jumped, and iOS's stale numbers left gaps. See docs/DECISIONS.md.)
 *
 * The box is as tall as the visible area and moved to it with a transform, updated only on iOS's
 * own viewport events, exactly like the post composer (LP-111). `keyboard` says whether the
 * keyboard is up, from the height alone, against the tallest the window has been (iOS shrinks
 * innerHeight with the keyboard).
 *
 * A drag that starts where nothing scrolls (the composer, the header) is cancelled so it cannot
 * pan the page under the box; with the keyboard up, one that goes down far enough closes it
 * (LP-104). The message list and a long message in the composer still scroll. The listener is
 * non-passive and registered at mount, because a browser that finds no cancellable listener when
 * the touch starts hands the gesture to the compositor.
 */
export function useKeyboardFrame(): { style: CSSProperties; keyboard: boolean; top: number; height: number | null } {
  const [frame, setFrame] = useState<{ top: number; height: number | null; keyboard: boolean }>({ top: 0, height: null, keyboard: false });
  const keyboardUp = useRef(false);
  keyboardUp.current = frame.keyboard;
  useEffect(() => {
    let startY: number | null = null;
    const start = (event: TouchEvent) => {
      startY = keyboardUp.current && !scrollsInside(event.target) ? (event.touches[0]?.clientY ?? null) : null;
    };
    const hold = (event: TouchEvent) => {
      if (scrollsInside(event.target)) return;
      if (event.cancelable) event.preventDefault();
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
    // LP-111: exactly what the post composer does (it never jumped): follow iOS's own viewport
    // events, no re-measuring during the keyboard's animation, placed by a transform. Whether the
    // keyboard is up is read from the height alone, so the composer's bottom padding changes in
    // the same frame as the box (tied to focus, it changed first and jumped 34 pt on closing).
    const update = () => {
      tallest = Math.max(tallest, window.innerHeight, document.documentElement.clientHeight);
      // In the apps the keyboard's own height too: the web view's visible area may not shrink.
      const area = visibleArea(viewport, window.innerHeight);
      const keyboard = tallest - area.height > 120;
      const next = { top: area.top, height: area.height, keyboard };
      setFrame((now) => (now.top === next.top && now.height === next.height && now.keyboard === next.keyboard ? now : next));
    };
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    const stopNative = onNativeKeyboard(update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
      stopNative();
    };
  }, []);
  return {
    style: { position: 'fixed', left: 0, right: 0, top: 0, height: frame.height ?? '100dvh', transform: frame.top ? `translateY(${frame.top}px)` : undefined, zIndex: 45 },
    keyboard: frame.keyboard,
    top: frame.top,
    height: frame.height,
  };
}
