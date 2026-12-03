'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { nativePluginAvailable } from '../lib/native';

/**
 * LP-73: the tab bar drawn by iOS itself (Liquid Glass) in the app. React still decides
 * everything: which tabs, their names and icons, the open one, badges, hidden or compact. The
 * native side (`NativeChromePlugin.swift`) only draws that and sends taps back, so a change to the
 * tabs is a web change. Builds without the plugin (Android until LP-129, older iPhone builds, the
 * website) keep the web bar.
 */
export interface NativeTabItem {
  /** The tab's address, or `new` for the centre camera. */
  id: string;
  title: string;
  /** Spoken by VoiceOver. */
  label: string;
  /** SF Symbol names. */
  symbol: string;
  symbolSelected?: string;
  kind: 'tab' | 'action';
  selected: boolean;
  badge?: string;
  /** A photo in place of the symbol (the Portal tab). */
  image?: string;
}

interface NativeChromePlugin {
  setTabBar(options: { items: NativeTabItem[]; hidden: boolean; compact: boolean; dark: boolean }): Promise<void>;
  addListener(event: 'tabBarTap' | 'tabBarDoubleTap', listener: (data: { id: string }) => void): Promise<PluginListenerHandle>;
  addListener(event: 'tabBarLongPress', listener: (data: { id: string; x: number; y: number; width: number; height: number }) => void): Promise<PluginListenerHandle>;
}

const NativeChrome = registerPlugin<NativeChromePlugin>('NativeChrome');

/** SF Symbols for each tab, by address: outline, then filled while open. */
export const TAB_SYMBOLS: Record<string, [string, string]> = {
  '/': ['house', 'house.fill'],
  '/messages': ['message', 'message.fill'],
  '/search': ['magnifyingglass', 'magnifyingglass'],
  '/library': ['books.vertical', 'books.vertical.fill'],
  '/profile': ['person.crop.circle', 'person.crop.circle.fill'],
  '/menu': ['line.3.horizontal', 'line.3.horizontal'],
};

/** Whether this app build draws the tab bar itself. Read once: a build does not change while running. */
export function useNativeTabBar(): boolean {
  const [available, setAvailable] = useState(false);
  useEffect(() => setAvailable(nativePluginAvailable('NativeChrome')), []);
  return available;
}

/** Whether a dialog is open: every one is `aria-modal` and portalled to `<body>` (CLAUDE.md). */
function subscribeDialogs(changed: () => void) {
  const observer = new MutationObserver(changed);
  observer.observe(document.body, { childList: true });
  return () => observer.disconnect();
}
const dialogOpen = () => document.body.querySelector('[aria-modal="true"]') !== null;

function subscribeTheme(changed: () => void) {
  const observer = new MutationObserver(changed);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
}
const darkTheme = () => document.documentElement.dataset['theme'] === 'dark';

export function NativeTabBar({
  enabled,
  items,
  hidden,
  compact,
  onTap,
  onDoubleTap,
  onLongPress,
}: {
  enabled: boolean;
  items: NativeTabItem[];
  hidden: boolean;
  compact: boolean;
  onTap: (id: string) => void;
  onDoubleTap: (id: string) => void;
  onLongPress: (id: string, from: DOMRect) => void;
}) {
  // A dialog covers the whole screen, the bar included, as the web bar sits under its veil.
  const covered = useSyncExternalStore(subscribeDialogs, dialogOpen, () => false);
  const dark = useSyncExternalStore(subscribeTheme, darkTheme, () => false);
  const handlers = useRef({ onTap, onDoubleTap, onLongPress });
  handlers.current = { onTap, onDoubleTap, onLongPress };

  const description = JSON.stringify({ items, hidden: hidden || covered, compact, dark });
  useEffect(() => {
    if (!enabled) return;
    void NativeChrome.setTabBar(JSON.parse(description)).catch(() => undefined);
  }, [enabled, description]);

  // Leaving the shell (signed out) takes the bar away.
  useEffect(() => {
    if (!enabled) return;
    return () => void NativeChrome.setTabBar({ items: [], hidden: true, compact: false, dark: false }).catch(() => undefined);
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    const handles: Promise<PluginListenerHandle>[] = [
      NativeChrome.addListener('tabBarTap', ({ id }) => handlers.current.onTap(id)),
      NativeChrome.addListener('tabBarDoubleTap', ({ id }) => handlers.current.onDoubleTap(id)),
      NativeChrome.addListener('tabBarLongPress', ({ id, x, y, width, height }) => handlers.current.onLongPress(id, new DOMRect(x, y, width, height))),
    ];
    return () => {
      for (const handle of handles) void handle.then((h) => h.remove()).catch(() => undefined);
    };
  }, [enabled]);

  return null;
}
