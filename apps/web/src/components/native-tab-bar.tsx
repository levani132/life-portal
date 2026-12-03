'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { PluginListenerHandle } from '@capacitor/core';
import { NativeChrome } from '../lib/native-chrome';
import { THEME_APPLIED_EVENT } from '../lib/theme-runtime';
import { TAB_SWIPE_EVENT } from './tab-host';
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

/** SF Symbols for each tab, by address: outline, then filled while open. */
export const TAB_SYMBOLS: Record<string, [string, string]> = {
  '/': ['house', 'house.fill'],
  '/messages': ['message', 'message.fill'],
  '/search': ['magnifyingglass', 'magnifyingglass'],
  '/library': ['books.vertical', 'books.vertical.fill'],
  '/profile': ['person.crop.circle', 'person.crop.circle.fill'],
  '/menu': ['line.3.horizontal', 'line.3.horizontal'],
};

/**
 * How the native bar looks: the web bar's own design (global.css, `.portal-tabbar`), in points.
 * Only the open tab shows its name; scrolling down makes the capsule narrower (17rem) and shorter,
 * hides the names and shrinks the centre button. Change it here, and the app follows on its next
 * web update.
 */
export const NATIVE_TAB_STYLE = {
  labels: 'selected' as 'selected' | 'all' | 'none',
  maxWidth: 448,
  compactMaxWidth: 272,
  height: 64,
  compactHeight: 52,
  actionSize: 40,
  actionCompactScale: 0.8,
};

/** A theme role (`r g b` in a CSS variable) as `#rrggbb`, with an optional alpha 0 to 1. */
function roleHex(name: string, alpha?: number): string | undefined {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const parts = value.split(/\s+/).map(Number);
  if (parts.length !== 3 || parts.some((part) => !Number.isFinite(part))) return undefined;
  const hex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${parts.map(hex).join('')}${alpha === undefined ? '' : hex(alpha * 255)}`;
}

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

  // The centre button in the theme's ink with a surface-coloured plus, as on the web bar; the
  // open tab's pill is ink at 12%. Read again when the theme changes (`dark` follows it).
  const [themeVersion, setThemeVersion] = useState(0);
  useEffect(() => {
    const bump = () => setThemeVersion((version) => version + 1);
    window.addEventListener(THEME_APPLIED_EVENT, bump);
    return () => window.removeEventListener(THEME_APPLIED_EVENT, bump);
  }, []);
  const colors = useMemo(() => {
    void dark;
    void themeVersion;
    if (typeof document === 'undefined') return {};
    return { actionColor: roleHex('--ink'), actionIconColor: roleHex('--surface'), pillColor: roleHex('--ink', 0.12) };
  }, [dark, themeVersion]);
  const description = JSON.stringify({ items, hidden: hidden || covered, compact, dark, style: { ...NATIVE_TAB_STYLE, ...colors } });
  useEffect(() => {
    if (!enabled) return;
    void NativeChrome.setTabBar(JSON.parse(description)).catch(() => undefined);
  }, [enabled, description]);

  // Leaving the shell (signed out) takes the bar away.
  useEffect(() => {
    if (!enabled) return;
    return () => void NativeChrome.setTabBar({ items: [], hidden: true, compact: false, dark: false }).catch(() => undefined);
  }, [enabled]);

  // A swipe between tabs moves the native pill with the finger, as `--tab-swipe` moves the web one.
  // One message per frame at most: the latest progress wins.
  useEffect(() => {
    if (!enabled) return;
    let frame = 0;
    let pending: { progress: number | null; ms: number } | null = null;
    const send = () => {
      frame = 0;
      if (!pending) return;
      const { progress, ms } = pending;
      pending = null;
      void NativeChrome.setTabSwipe(progress === null ? {} : { progress, ...(ms ? { duration: ms / 1000 } : {}) }).catch(() => undefined);
    };
    const onSwipe = (event: Event) => {
      pending = (event as CustomEvent<{ progress: number | null; ms: number }>).detail;
      // The end of a swipe and a settling go out at once; finger moves wait for the next frame.
      if (pending.progress === null || pending.ms) send();
      else if (!frame) frame = requestAnimationFrame(send);
    };
    window.addEventListener(TAB_SWIPE_EVENT, onSwipe);
    return () => {
      window.removeEventListener(TAB_SWIPE_EVENT, onSwipe);
      if (frame) cancelAnimationFrame(frame);
    };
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
