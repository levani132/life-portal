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
  showActions(options: { title?: string; items: NativeAction[]; x?: number; y?: number; width?: number; height?: number }): Promise<{ id?: string }>;
  /** The web-app copy built into the app, if the build wrote one. */
  builtInBundle(): Promise<{ id?: string }>;
  addListener(event: 'tabBarTap' | 'tabBarDoubleTap' | 'buttonTap', listener: (data: { id: string }) => void): Promise<PluginListenerHandle>;
  /** LP-256: the phone was shaken (UIKit's shake gesture; no motion permission). */
  addListener(event: 'shake', listener: () => void): Promise<PluginListenerHandle>;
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
 * `from` is the button that opened it: on iOS 26 the sheet is a popover pointing at it (without
 * it, the sheet points at the bottom of the screen).
 */
export async function chooseNativeAction(items: NativeAction[], title?: string, from?: Element | null): Promise<string | undefined | null> {
  if (!nativeActionsAvailable()) return null;
  const rect = from?.getBoundingClientRect();
  const anchor = rect && rect.width > 0 ? { x: Math.round(rect.left), y: Math.round(rect.top), width: Math.round(rect.width), height: Math.round(rect.height) } : {};
  try {
    return (await NativeChrome.showActions({ items, ...(title ? { title } : {}), ...anchor })).id;
  } catch {
    // An older build without action sheets: the web menu instead.
    return null;
  }
}
