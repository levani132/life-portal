'use client';

import { useEffect, useState, type CSSProperties } from 'react';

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
 */
export function useKeyboardFrame(): CSSProperties | null {
  const [frame, setFrame] = useState<{ top: number; height: number } | null>(null);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => {
      const open = editing() && window.innerHeight - viewport.height > 120;
      setFrame(open ? { top: Math.round(viewport.offsetTop), height: Math.round(viewport.height) } : null);
    };
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    window.addEventListener('focusin', update);
    window.addEventListener('focusout', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
      window.removeEventListener('focusin', update);
      window.removeEventListener('focusout', update);
    };
  }, []);
  return frame ? { position: 'fixed', left: 0, right: 0, top: frame.top, height: frame.height, zIndex: 45 } : null;
}
