'use client';

import { registerPlugin } from '@capacitor/core';
import { nativePlatform, nativePluginAvailable } from './native';

/**
 * LP-152: the app follows the phone's text size. Everything is in rem, so the root size scales
 * whole layouts (spacing with the text), the way Dynamic Type does on iOS. The scale is capped
 * (`MIN_SCALE`..`MAX_SCALE`) because the largest accessibility sizes would not fit a phone's
 * width; within the cap every screen was checked at phone width.
 *
 * - iPhone (app and Safari): Safari exposes Dynamic Type through `font: -apple-system-body`,
 *   17px at the default size, so measuring it gives the scale with no native code.
 * - Android app: `LpDisplay.textScale()` reads the system font scale; the plugin also stops the
 *   web view scaling text by itself, so nothing is scaled twice.
 * - Elsewhere nothing changes: browsers have their own zoom.
 *
 * "Text size" in Settings can turn it off on this device (`lp.textSize` = `standard`).
 */
export const MIN_SCALE = 0.85;
/**
 * LP-207: raised from 1.3 after the main screens, the log sheet, the workout, the coach chat and
 * settings were checked at 1.6 and 2.0 at phone width; above 1.3 the tab strips scroll sideways
 * (`data-large-text`). 2.0 still cuts the meal chips, the coach header and the workout bar.
 */
export const MAX_SCALE = 1.6;
const KEY = 'lp.textSize';

export type TextSizeChoice = 'phone' | 'standard';

interface LpDisplayPlugin {
  textScale(): Promise<{ scale: number }>;
}
const LpDisplay = registerPlugin<LpDisplayPlugin>('LpDisplay');

/** The phone's scale, kept within what the screens were checked at. Pure. */
export function cappedScale(scale: number): number {
  if (!Number.isFinite(scale) || scale <= 0) return 1;
  return Math.round(Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale)) * 100) / 100;
}

export function textSizeChoice(): TextSizeChoice {
  try {
    return localStorage.getItem(KEY) === 'standard' ? 'standard' : 'phone';
  } catch {
    return 'phone';
  }
}

export function setTextSizeChoice(choice: TextSizeChoice) {
  try {
    if (choice === 'standard') localStorage.setItem(KEY, 'standard');
    else localStorage.removeItem(KEY);
  } catch {
    /* this time only */
  }
  void applyTextScale();
}

/** iOS: Dynamic Type's body size against its default 17px. */
function appleScale(): number | undefined {
  if (!/iPhone|iPad|iPod/.test(navigator.userAgent) && !(navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return undefined;
  const probe = document.createElement('span');
  probe.style.cssText = 'font: -apple-system-body; position: absolute; visibility: hidden';
  probe.textContent = 'x';
  document.body.appendChild(probe);
  const size = parseFloat(getComputedStyle(probe).fontSize);
  probe.remove();
  return size > 0 ? size / 17 : undefined;
}

/** The phone's own scale, before the cap; 1 where there is none. */
export async function phoneScale(): Promise<number> {
  if (nativePlatform() === 'android') {
    if (!nativePluginAvailable('LpDisplay')) return 1;
    return (await LpDisplay.textScale().catch(() => ({ scale: 1 }))).scale;
  }
  return appleScale() ?? 1;
}

export async function applyTextScale(): Promise<number> {
  const scale = textSizeChoice() === 'standard' ? 1 : cappedScale(await phoneScale());
  document.documentElement.style.setProperty('--text-scale', String(scale));
  // LP-207: layouts that change only above the usual sizes (tab strips that scroll sideways).
  document.documentElement.toggleAttribute('data-large-text', scale > 1.3);
  return scale;
}

/** Mounted once: applies now, and again when the app comes back (the size may have changed). */
export function startTextScale(): () => void {
  void applyTextScale();
  const again = () => document.visibilityState === 'visible' && void applyTextScale();
  document.addEventListener('visibilitychange', again);
  return () => document.removeEventListener('visibilitychange', again);
}
