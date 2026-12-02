'use client';

/**
 * LP-70: whether the web app is running inside the native iPhone or Android app (the Capacitor
 * shell in `apps/mobile`). Read once, from the bridge the shell injects before the page's own
 * scripts; the shell also appends `LifePortalApp` to the user agent, which is how a server or a
 * screen test can tell. Everything the web only imitates (web push, the service worker, Google's
 * browser sign-in, Paddle's checkout) checks this and steps aside inside the app.
 */
export type NativePlatform = 'ios' | 'android';

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
}

export const NATIVE_USER_AGENT = 'LifePortalApp';

export function nativePlatform(): NativePlatform | null {
  if (typeof window === 'undefined') return null;
  const capacitor = (window as Window & { Capacitor?: CapacitorGlobal }).Capacitor;
  if (!capacitor?.isNativePlatform?.()) return null;
  const platform = capacitor.getPlatform?.();
  return platform === 'ios' || platform === 'android' ? platform : null;
}

export function isNativeApp(): boolean {
  return nativePlatform() !== null;
}
