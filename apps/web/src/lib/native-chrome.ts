'use client';

import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { NativeTabItem } from '../components/native-tab-bar';

/** LP-73: the app's own native helpers (`NativeChromePlugin.swift`). Check `nativePluginAvailable('NativeChrome')` first. */
export interface NativeChromePlugin {
  setTabBar(options: { items: NativeTabItem[]; hidden: boolean; compact: boolean; dark: boolean; style?: Record<string, string | number | undefined> }): Promise<void>;
  /** The web-app copy built into the app, if the build wrote one. */
  builtInBundle(): Promise<{ id?: string }>;
  addListener(event: 'tabBarTap' | 'tabBarDoubleTap', listener: (data: { id: string }) => void): Promise<PluginListenerHandle>;
  addListener(event: 'tabBarLongPress', listener: (data: { id: string; x: number; y: number; width: number; height: number }) => void): Promise<PluginListenerHandle>;
}

export const NativeChrome = registerPlugin<NativeChromePlugin>('NativeChrome');
