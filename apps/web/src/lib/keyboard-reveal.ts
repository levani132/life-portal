'use client';

/**
 * In the iPhone and Android apps the web view is not resized for the keyboard (`Keyboard.resize:
 * 'none'` in capacitor.config.ts, so the chat and the post composer can lay themselves out:
 * LP-110/111), and nothing moved a field the keyboard covered: a comment reply or the password on
 * the sign-in page was typed blind (owner, 2026-12-03). While the keyboard is up this gives the
 * page and dialogs room at the bottom (`--kb-inset`, global.css) and scrolls the focused field
 * just above the keyboard. Screens that follow the keyboard themselves (`data-kb-frame`) are left
 * alone.
 */
import { onNativeKeyboard, visibleArea } from './native-keyboard';

const MARGIN = 16;
const FIELD = 'input, textarea, select, [contenteditable="true"], [contenteditable=""]';

/** How far to scroll so a field ending at `bottom` sits `MARGIN` above the keyboard; 0 when it shows. Pure. */
export function revealBy(field: { top: number; bottom: number }, visible: { top: number; bottom: number }, margin = MARGIN): number {
  if (field.bottom <= visible.bottom - margin) return field.top < visible.top ? field.top - visible.top - margin : 0;
  // Never so far that its top goes off the top of what is visible.
  return Math.min(field.bottom - (visible.bottom - margin), Math.max(0, field.top - visible.top - margin));
}

function scroller(el: Element): Element | null {
  for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight + 1) return node;
  }
  return null;
}

export function startKeyboardReveal(): () => void {
  const viewport = window.visualViewport;
  if (!viewport) return () => undefined;
  const root = document.documentElement;
  let tallest = Math.max(window.innerHeight, root.clientHeight);
  let timer: number | undefined;

  const reveal = () => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || !el.matches?.(FIELD) || el.closest('[data-kb-frame]')) return;
    const rect = el.getBoundingClientRect();
    const area = visibleArea(viewport, window.innerHeight);
    const visible = { top: area.top, bottom: area.top + area.height };
    const by = revealBy(rect, visible);
    if (Math.abs(by) < 2) return;
    const box = scroller(el);
    if (box) box.scrollBy({ top: by, behavior: 'smooth' });
    else window.scrollBy({ top: by, behavior: 'smooth' });
  };

  const update = () => {
    tallest = Math.max(tallest, window.innerHeight, root.clientHeight);
    const covered = tallest - visibleArea(viewport, window.innerHeight).height;
    const up = covered > 120;
    root.style.setProperty('--kb-inset', up ? `${Math.round(covered)}px` : '0px');
    window.clearTimeout(timer);
    // After the room is laid out and iOS has settled the keyboard's size.
    if (up) timer = window.setTimeout(reveal, 60);
  };
  const focused = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(reveal, 300);
  };

  viewport.addEventListener('resize', update);
  document.addEventListener('focusin', focused);
  const stopNative = onNativeKeyboard(update);
  update();
  return () => {
    stopNative();
    viewport.removeEventListener('resize', update);
    document.removeEventListener('focusin', focused);
    window.clearTimeout(timer);
    root.style.removeProperty('--kb-inset');
  };
}
