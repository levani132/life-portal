'use client';

import { useEffect } from 'react';
import { nativePlatform } from '../lib/native';
import { NATIVE_BUILD } from '../lib/native-build';
import { startLiveUpdates } from '../lib/live-update';

/**
 * LP-70: inside the native app, marks the page (`<html data-native="ios|android">`, for styles
 * that differ there) and takes the launch screen away as soon as the app has drawn, instead of
 * after the shell's fixed fallback time, and starts the bundle updates (LP-130). Does nothing in a
 * browser.
 */
export function NativeShell() {
  useEffect(() => {
    const platform = nativePlatform();
    if (!platform) return;
    document.documentElement.dataset['native'] = platform;
    void import('@capacitor/splash-screen').then(({ SplashScreen }) => SplashScreen.hide({ fadeOutDuration: 150 })).catch(() => undefined);
    // LP-130: only the copy the app carries updates itself; a build that opens the website does not.
    if (NATIVE_BUILD) void startLiveUpdates().catch(() => undefined);
  }, []);
  return null;
}
