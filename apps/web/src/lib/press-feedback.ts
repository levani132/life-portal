'use client';

import { haptic } from './haptics';

/**
 * LP-169: the feel of a native button, app-wide, from one listener. The moment a finger lands on a
 * button it presses in (`data-pressed`, styled in `global.css`), and springs back when it lifts or
 * the finger moves away to scroll. The main actions also give a light tap from the phone.
 *
 * Which buttons:
 * - press-in: every `.btn` (primary, ghost, danger) and anything marked `data-press` (or given the
 *   `press` class, for a class string shared by many buttons);
 * - light tap as well: `.btn-primary` and anything marked `data-haptic` (the tab bar, the centre
 *   button, a workout's Pause and Finish, Like, Send). A control that already gives its own
 *   feedback on success (a set's tick, a shutter) keeps it and is marked `data-press` only.
 * `data-haptic-only`: the tap without the press-in, for controls that animate themselves (the tab
 * bar's pill). A disabled button does neither. `data-no-press` opts out.
 */
const PRESSABLE = '.btn, .btn-primary, .btn-ghost, .btn-danger, [data-press], .press, [data-haptic], [data-haptic-only]';
const HAPTIC = '.btn-primary, [data-haptic], [data-haptic-only]';

let started = false;
let current: HTMLElement | null = null;

function release() {
  if (!current) return;
  current.removeAttribute('data-pressed');
  current = null;
}

export function startPressFeedback(): void {
  if (started || typeof document === 'undefined') return;
  started = true;
  document.addEventListener(
    'pointerdown',
    (event) => {
      if (!event.isPrimary || event.button > 0) return;
      const target = (event.target as Element | null)?.closest?.<HTMLElement>(PRESSABLE);
      if (!target || target.closest('[data-no-press]')) return;
      if ((target as HTMLButtonElement).disabled || target.getAttribute('aria-disabled') === 'true') return;
      release();
      current = target;
      target.setAttribute('data-pressed', '');
      if (target.matches(HAPTIC)) haptic('select');
    },
    { passive: true, capture: true },
  );
  for (const name of ['pointerup', 'pointercancel', 'dragstart'] as const) document.addEventListener(name, release, { passive: true, capture: true });
  // A finger that slides off the button (or starts a scroll) lets it go, as on iOS.
  document.addEventListener(
    'pointermove',
    (event) => {
      if (!current) return;
      const rect = current.getBoundingClientRect();
      const slack = 24;
      if (event.clientX < rect.left - slack || event.clientX > rect.right + slack || event.clientY < rect.top - slack || event.clientY > rect.bottom + slack) release();
    },
    { passive: true, capture: true },
  );
  window.addEventListener('scroll', release, { passive: true, capture: true });
  window.addEventListener('blur', release);
}
