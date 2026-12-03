'use client';

import { useEffect } from 'react';
import { nativePlatform } from '../lib/native';
import { NATIVE_BUILD } from '../lib/native-build';
import { startLiveUpdates } from '../lib/live-update';

/**
 * LP-70: inside the native app, marks the page (`<html data-native="ios|android">`, for styles;
 * on any Android also `data-os="android"`, LP-148
 * that differ there) and takes the launch screen away as soon as the app has drawn, instead of
 * after the shell's fixed fallback time, and starts the bundle updates (LP-130). Does nothing in a
 * browser.
 */
export function NativeShell() {
  useEffect(() => {
    // LP-148: Android (app or browser) draws glass over a wallpaper differently (global.css).
    if (/Android/i.test(navigator.userAgent)) document.documentElement.dataset['os'] = 'android';
    const platform = nativePlatform();
    if (!platform) return;
    document.documentElement.dataset['native'] = platform;
    void import('@capacitor/splash-screen').then(({ SplashScreen }) => SplashScreen.hide({ fadeOutDuration: 150 })).catch(() => undefined);
    // LP-130: only the copy the app carries updates itself; a build that opens the website does not.
    if (NATIVE_BUILD) void startLiveUpdates().catch(() => undefined);
    // LP-140: no "‹ › Done" bar above the iPhone keyboard; the keyboard's own swipe closes it.
    if (platform === 'ios') {
      void import('@capacitor/keyboard').then(({ Keyboard }) => Keyboard.setAccessoryBarVisible({ isVisible: false })).catch(() => undefined);
    }
    // LP-140: Android's back button (and back gesture) closes the dialog on top, else goes back
    // the way the shell's arrow does, and at the start of the history leaves the app in the
    // background (as Android apps do) instead of closing it.
    let removed = false;
    let remove: (() => Promise<void>) | undefined;
    if (platform === 'android') {
      void import('@capacitor/app')
        .then(({ App }) =>
          App.addListener('backButton', ({ canGoBack }) => androidBack(canGoBack, () => void App.minimizeApp())),
        )
        .then((handle) => {
          if (removed) void handle.remove();
          else remove = () => handle.remove();
        })
        .catch(() => undefined);
    }
    return () => {
      removed = true;
      void remove?.();
    };
  }, []);
  return null;
}

/**
 * LP-140: one press of Android's back. A dialog (every one is `aria-modal`, `Modal` and
 * `FolderSheet` alike) is closed the way Escape closes it, so only the top one goes; otherwise the
 * history goes back one step, a `popstate` like the shell's arrow; with nothing behind, `leave`.
 */
export function androidBack(canGoBack: boolean, leave: () => void): void {
  if (document.querySelector('[aria-modal="true"]')) {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    return;
  }
  if (canGoBack && window.history.length > 1) window.history.back();
  else leave();
}
