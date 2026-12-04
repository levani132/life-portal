'use client';
import { registerPlugin } from '@capacitor/core';
import type { WidgetSnapshot } from '@life-portal/shared-types';
import { api, onSuccessfulWrite, tokens } from './api';
import { todayLocal } from './local-day';
import { nativePluginAvailable } from './native';

/**
 * LP-143: the phone's home-screen and lock-screen widgets. They draw what the app last handed
 * over and never call the API, so the app refreshes them: when it opens or comes back, when it
 * goes to the background, and a few seconds after anything is saved. Signing out clears them.
 */
interface LpWidgetsPlugin {
  update(options: { snapshot: string }): Promise<void>;
  clear(): Promise<void>;
}
const LpWidgets = registerPlugin<LpWidgetsPlugin>('LpWidgets');
const available = () => nativePluginAvailable('LpWidgets');

let running: Promise<void> | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

/** Reads today's numbers and hands them to the widgets. Never throws. */
export function refreshWidgets(): Promise<void> {
  if (!available() || !tokens.present) return Promise.resolve();
  running ??= api
    .get<WidgetSnapshot>(`/widgets/today?today=${todayLocal()}`)
    .then((snapshot) => LpWidgets.update({ snapshot: JSON.stringify(snapshot) }))
    .catch(() => undefined)
    .finally(() => {
      running = null;
    });
  return running;
}

/** After a write: once things settle, so a meal of five foods refreshes once. */
function soon() {
  clearTimeout(timer);
  timer = setTimeout(() => void refreshWidgets(), 4000);
}

/** Signing out: the widgets stop showing this account's numbers at once. */
export function clearWidgets(): void {
  clearTimeout(timer);
  if (available()) void LpWidgets.clear().catch(() => undefined);
}

/** Starts the refreshing; returns the way to stop it. Mounted once by the native shell. */
export function startWidgetSync(): () => void {
  if (!available()) return () => undefined;
  void refreshWidgets();
  const visibility = () => void refreshWidgets();
  document.addEventListener('visibilitychange', visibility);
  const stopWrites = onSuccessfulWrite((_method, path) => {
    // Food and training, and the coach's cards (a logged meal, a weigh-in, a plan).
    if (/^\/(nutrition|training|programmes|ai\/chat\/messages\/[^/]+\/cards)\b/.test(path)) soon();
  });
  return () => {
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', visibility);
    stopWrites();
  };
}
