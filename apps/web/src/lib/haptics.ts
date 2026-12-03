'use client';

import { nativePlatform } from './native';

/**
 * LP-140: one place for the little taps the phone gives back. In the native app they are the
 * system's own haptics (the Taptic Engine on an iPhone, which `navigator.vibrate` cannot reach);
 * in a browser, a short vibration where the browser allows one (Android Chrome), and nothing
 * elsewhere. Never awaited, never throws: a missing motor is not an error.
 *
 * - `select`: a light tick (a long press lifts a card, a pull arms the refresh).
 * - `tap`: a firm tap (a set ticked, a photo taken).
 * - `success`: something finished well (rest over, a record, a level).
 * - `warning`: something needs a look.
 */
export type HapticKind = 'select' | 'tap' | 'success' | 'warning';

const VIBRATION_MS: Record<HapticKind, number | number[]> = {
  select: 8,
  tap: 15,
  success: [12, 60, 18],
  warning: [25, 80, 25],
};

export function haptic(kind: HapticKind): void {
  try {
    if (nativePlatform()) {
      void import('@capacitor/haptics')
        .then(({ Haptics, ImpactStyle, NotificationType }) => {
          if (kind === 'select') return Haptics.impact({ style: ImpactStyle.Light });
          if (kind === 'tap') return Haptics.impact({ style: ImpactStyle.Medium });
          return Haptics.notification({ type: kind === 'success' ? NotificationType.Success : NotificationType.Warning });
        })
        .catch(() => undefined);
      return;
    }
    if (typeof navigator !== 'undefined') navigator.vibrate?.(VIBRATION_MS[kind]);
  } catch {
    // No motor, or the browser refused (no user gesture yet): nothing to do.
  }
}
