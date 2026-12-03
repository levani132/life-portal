'use client';

import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { NativeTabItem } from '../components/native-tab-bar';

/** LP-73: the app's own native helpers (`NativeChromePlugin.swift`). Check `nativePluginAvailable('NativeChrome')` first. */
export interface NativeChromePlugin {
  setTabBar(options: { items: NativeTabItem[]; hidden: boolean; compact: boolean; dark: boolean; style?: Record<string, string | number | undefined> }): Promise<void>;
  /** A tab swipe's progress (-1 to 1) for the pill; nothing when it ends; `duration` (s) to ease. */
  setTabSwipe(options: { progress?: number; duration?: number }): Promise<void>;
  /** Glass buttons over the page, at the given places (web view points). */
  setButtons(options: { buttons: NativeButtonSpec[]; hidden: boolean; dark: boolean }): Promise<void>;
  /** The web-app copy built into the app, if the build wrote one. */
  builtInBundle(): Promise<{ id?: string }>;
  addListener(event: 'tabBarTap' | 'tabBarDoubleTap' | 'buttonTap', listener: (data: { id: string }) => void): Promise<PluginListenerHandle>;
  addListener(event: 'tabBarLongPress', listener: (data: { id: string; x: number; y: number; width: number; height: number }) => void): Promise<PluginListenerHandle>;
}

export interface NativeButtonSpec {
  id: string;
  /** An SF Symbol name. */
  symbol: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  badge?: string;
}

export const NativeChrome = registerPlugin<NativeChromePlugin>('NativeChrome');
