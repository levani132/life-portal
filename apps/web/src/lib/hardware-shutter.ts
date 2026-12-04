'use client';

import { useEffect, useRef } from 'react';
import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { nativePluginAvailable } from './native';

/**
 * LP-162: the phone's volume buttons (and a camera key, where the phone hands one to the app) take
 * the photo while one of the app's cameras is open, as in the phone's own camera. Only in the app:
 * a browser tab is never given those keys. Android consumes the keys in `MainActivity`; iOS watches
 * the volume and puts it back (`LpShutterPlugin.swift`). Off again when the camera closes, so the
 * buttons change the volume everywhere else.
 */
interface LpShutterPlugin {
  start(): Promise<void>;
  stop(): Promise<void>;
  addListener(
    event: 'shutter',
    listener: () => void,
  ): Promise<PluginListenerHandle>;
}

const LpShutter = registerPlugin<LpShutterPlugin>('LpShutter');

/** Presses closer together than this are one press (iOS can report a held button twice). */
const DEBOUNCE_MS = 400;

export function useHardwareShutter(
  enabled: boolean,
  onPress: () => void,
): void {
  const press = useRef(onPress);
  press.current = onPress;
  useEffect(() => {
    if (!enabled) return;
    if (!nativePluginAvailable('LpShutter')) {
      // Shows in Xcode's and Android Studio's consoles: this build has no shutter plugin.
      if (typeof window !== 'undefined' && (window as Window & { Capacitor?: unknown }).Capacitor) console.info('[LpShutter] not in this build');
      return;
    }
    console.info('[LpShutter] on');
    let handle: PluginListenerHandle | undefined;
    let stopped = false;
    let last = 0;
    void LpShutter.addListener('shutter', () => {
      const now = Date.now();
      if (now - last < DEBOUNCE_MS) return;
      last = now;
      console.info('[LpShutter] shutter');
      press.current();
    }).then((h) => {
      if (stopped) void h.remove();
      else handle = h;
    });
    void LpShutter.start().catch(() => undefined);
    return () => {
      stopped = true;
      void handle?.remove();
      void LpShutter.stop().catch(() => undefined);
    };
  }, [enabled]);
}
