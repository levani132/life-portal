'use client';

import { registerPlugin } from '@capacitor/core';
import { api } from './api';
import { nativePluginAvailable } from './native';

/**
 * LP-132: Apple Health, read by the iPhone app itself (`LpHealthPlugin.swift`); the Shortcut is
 * gone. The app asks once (the system's sheet), then reads hourly steps and active energy and the
 * body weights since its last sync and posts them with the person's own session
 * (`POST /nutrition/health/native`). It syncs when the app opens and when it comes back after a
 * while, never more than every `SYNC_EVERY_MS`.
 */
interface ActivityHour {
  type: 'steps' | 'activeEnergy';
  start: string;
  end: string;
  value: number;
}
interface WeightReading {
  id: string;
  at: string;
  grams: number;
  source?: string;
}
interface LpHealth {
  isAvailable(): Promise<{ available: boolean }>;
  requestAuthorization(): Promise<{ granted: boolean }>;
  readActivity(options: { since: string }): Promise<{ hours: ActivityHour[] }>;
  readWeights(options: { since: string }): Promise<{ weights: WeightReading[] }>;
}

const LpHealth = registerPlugin<LpHealth>('LpHealth');

export const SYNC_EVERY_MS = 15 * 60 * 1000;
/** How far back the first sync reads activity, and weights. */
const FIRST_ACTIVITY_DAYS = 14;
const FIRST_WEIGHT_DAYS = 365;
/** Each later sync rereads the last hours too: an hour still going on was sent half-full. */
const OVERLAP_MS = 3 * 3600 * 1000;
/** The server's cap per request (`HEALTH_MAX_HOURS`). */
const HOURS_PER_REQUEST = 2 * 24 * 31;

const syncedKey = (userId: string) => `lp.health.synced:${userId}`;

/** Whether this app build can read Apple Health (an iPhone build with the plugin). */
export function healthAvailable(): boolean {
  return nativePluginAvailable('LpHealth');
}

/** Whether this phone has synced Health for this account before (so it may sync on its own). */
export function healthConnectedHere(userId: string): boolean {
  try {
    return localStorage.getItem(syncedKey(userId)) !== null;
  } catch {
    return false;
  }
}

/** Forgets that this phone syncs Health for this account (Disconnect, sign-out). */
export function forgetHealthHere(userId: string): void {
  try {
    localStorage.removeItem(syncedKey(userId));
  } catch {
    /* nothing kept */
  }
}

/**
 * One weigh-in per day: a day's latest reading, in whole grams, on the phone's own calendar day.
 * Readings outside what a weigh-in allows are left out. Pure, for the test.
 */
export function dailyWeights(readings: WeightReading[]): { day: string; weightGrams: number }[] {
  const byDay = new Map<string, { at: number; grams: number }>();
  for (const reading of readings) {
    const at = Date.parse(reading.at);
    if (!Number.isFinite(at)) continue;
    const date = new Date(at);
    const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const kept = byDay.get(day);
    if (!kept || at >= kept.at) byDay.set(day, { at, grams: reading.grams });
  }
  return [...byDay.entries()]
    .map(([day, { grams }]) => ({ day, weightGrams: Math.round(grams) }))
    .filter(({ weightGrams }) => weightGrams >= 20_000 && weightGrams <= 400_000)
    .sort((a, b) => a.day.localeCompare(b.day));
}

let running: Promise<SyncResult> | null = null;

export interface SyncResult {
  hours: number;
  weighIns: number;
}

/**
 * Reads Apple Health since the last sync and sends it. `ask` shows the system sheet first (the
 * first time, from a tap); without it, a sync only happens for an account this phone already
 * syncs. Throws on refusal or a failed upload, so a tap can say so.
 */
export async function syncHealth(userId: string, { ask = false } = {}): Promise<SyncResult | null> {
  if (!healthAvailable()) return null;
  if (!ask && !healthConnectedHere(userId)) return null;
  running ??= (async () => {
    try {
      if (ask) await LpHealth.requestAuthorization();
      const now = Date.now();
      let last: number | null = null;
      try {
        const kept = localStorage.getItem(syncedKey(userId));
        last = kept ? Number(kept) : null;
      } catch {
        last = null;
      }
      const activitySince = new Date(last ? Math.max(last - OVERLAP_MS, now - FIRST_ACTIVITY_DAYS * 86_400_000) : now - FIRST_ACTIVITY_DAYS * 86_400_000);
      const weightSince = new Date(last ? last - OVERLAP_MS : now - FIRST_WEIGHT_DAYS * 86_400_000);
      const [{ hours }, { weights }] = await Promise.all([
        LpHealth.readActivity({ since: activitySince.toISOString() }),
        LpHealth.readWeights({ since: weightSince.toISOString() }),
      ]);
      const days = dailyWeights(weights);
      let weighIns = 0;
      for (let index = 0; index === 0 || index < hours.length; index += HOURS_PER_REQUEST) {
        const answer = await api.post<{ received: number; weighIns: number }>('/nutrition/health/native', {
          hours: hours.slice(index, index + HOURS_PER_REQUEST),
          ...(index === 0 && days.length ? { weights: days } : {}),
        });
        weighIns += answer.weighIns;
      }
      try {
        localStorage.setItem(syncedKey(userId), String(now));
      } catch {
        /* the next sync rereads a little more */
      }
      return { hours: hours.length, weighIns };
    } finally {
      running = null;
    }
  })();
  return running;
}
