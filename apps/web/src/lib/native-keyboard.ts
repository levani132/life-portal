'use client';

import { nativePlatform } from './native';

/**
 * The keyboard's height as the app itself reports it (Capacitor's `keyboardWillShow` /
 * `keyboardWillHide`), in CSS px; 0 when it is down or outside the app.
 *
 * In the apps the web view is not resized for the keyboard (`Keyboard.resize: 'none'`), and the
 * browser's visible area (`visualViewport`) does not always shrink with it in a web view: the chat
 * then laid itself out as if there were no keyboard and the composer sat under it (owner,
 * 2026-12-04). The app's own events always come, before the keyboard moves, with its exact
 * height; the screens that follow the keyboard take whichever of the two says less is visible.
 */
let height = 0;
const listeners = new Set<() => void>();
let started = false;

function start() {
  if (started || !nativePlatform()) return;
  started = true;
  void import('@capacitor/keyboard')
    .then(({ Keyboard }) => {
      const set = (next: number) => {
        if (next === height) return;
        height = next;
        for (const listener of listeners) listener();
      };
      void Keyboard.addListener('keyboardWillShow', ({ keyboardHeight }) => set(Math.max(0, Math.round(keyboardHeight))));
      void Keyboard.addListener('keyboardWillHide', () => set(0));
    })
    .catch(() => undefined);
}

export function nativeKeyboardHeight(): number {
  return height;
}

/** Calls `listener` whenever the app's keyboard height changes. Returns the unsubscribe. */
export function onNativeKeyboard(listener: () => void): () => void {
  start();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * What is visible above the keyboard: the browser's own visible area, or, when the app says the
 * keyboard covers more than that, the window less the keyboard. Pure apart from reading the two.
 */
export function visibleArea(viewport: { height: number; offsetTop: number }, windowHeight: number, keyboard = height): { top: number; height: number } {
  if (keyboard > 0 && windowHeight - keyboard < viewport.height) return { top: 0, height: windowHeight - keyboard };
  return { top: viewport.offsetTop, height: viewport.height };
}
