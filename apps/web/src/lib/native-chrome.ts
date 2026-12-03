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
  /** An iOS action sheet; resolves the chosen id, or nothing when cancelled. */
  showActions(options: { title?: string; items: NativeAction[] }): Promise<{ id?: string }>;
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

export interface NativeAction {
  id: string;
  label: string;
  destructive?: boolean;
  checked?: boolean;
  disabled?: boolean;
}

export const NativeChrome = registerPlugin<NativeChromePlugin>('NativeChrome');

/** Whether "…" menus open as iOS action sheets here (an iPhone build with the plugin). */
export function nativeActionsAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  const capacitor = (window as Window & { Capacitor?: { isNativePlatform?: () => boolean; isPluginAvailable?: (name: string) => boolean; getPlatform?: () => string } }).Capacitor;
  return Boolean(capacitor?.isNativePlatform?.() && capacitor.getPlatform?.() === 'ios' && capacitor.isPluginAvailable?.('NativeChrome'));
}

/**
 * LP-73: a "…" menu as an iOS action sheet where the app draws it; `null` where it cannot (the
 * caller then opens its web menu). Resolves the chosen id, or `undefined` when cancelled.
 */
export async function chooseNativeAction(items: NativeAction[], title?: string): Promise<string | undefined | null> {
  if (!nativeActionsAvailable()) return null;
  try {
    return (await NativeChrome.showActions({ items, ...(title ? { title } : {}) })).id;
  } catch {
    // An older build without action sheets: the web menu instead.
    return null;
  }
}
