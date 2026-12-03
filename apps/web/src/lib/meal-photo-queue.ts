'use client';

import { useCallback, useEffect, useState } from 'react';
import type { MealGuess, MealSlot } from '@life-portal/shared-types';
import { ApiError, NetworkError, request } from './api';
import { offlineCache, useOfflineAccount } from './offline/runtime';

/**
 * LP-138: a meal photo taken without a connection, kept on the phone and read when the connection
 * returns. Nothing is logged by that: the read photo waits on Food for the person to review, like
 * a photo read at once. The guess is sent with an `Idempotency-Key`, so a retry after a lost
 * answer replays the same guess instead of reading (and counting) it twice. Kept in the account's
 * offline store (`nutrition:` keys, removed on sign-out); at most `MAX_WAITING`.
 */
export const MAX_WAITING = 5;
const KEY = 'nutrition:photo-wait';

export interface WaitingPhoto {
  id: string;
  /** The JPEGs as they will be sent (base64). */
  photo: string;
  thumb: string;
  /** The day and meal it was taken for, in the eater's time. */
  day: string;
  slot: MealSlot;
  takenAt: string;
  guess?: MealGuess;
  /** A refusal (out of photo reads today, say): shown, kept until discarded. */
  problem?: string;
}

const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

async function read(): Promise<WaitingPhoto[]> {
  return ((await offlineCache()?.get<WaitingPhoto[]>(KEY).catch(() => undefined)) ?? []).slice(0, MAX_WAITING);
}

async function write(items: WaitingPhoto[]) {
  const cache = offlineCache();
  if (!cache) throw new Error('This phone cannot keep it. Try again with a connection.');
  await (items.length ? cache.put(KEY, items) : cache.remove(KEY));
  changed();
}

export async function keepMealPhoto(input: Omit<WaitingPhoto, 'id' | 'takenAt'>): Promise<void> {
  const items = await read();
  if (items.length >= MAX_WAITING) throw new Error(`Up to ${MAX_WAITING} photos can wait. Review or discard one first.`);
  await write([...items, { ...input, id: crypto.randomUUID(), takenAt: new Date().toISOString() }]);
}

export async function dropMealPhoto(id: string): Promise<void> {
  await write((await read()).filter((item) => item.id !== id));
}

let reading = false;

/** Reads every waiting photo it can; stops at the first one without an answer (still offline). */
export async function readWaitingPhotos(): Promise<void> {
  if (reading) return;
  reading = true;
  try {
    for (const item of await read()) {
      if (item.guess || item.problem) continue;
      try {
        const guess = await request<MealGuess>('/nutrition/meal-guess', {
          method: 'POST',
          body: { photo: item.photo, thumb: item.thumb, consent: true },
          headers: { 'Idempotency-Key': `meal-photo:${item.id}` },
        });
        // Read: the full photo is no longer needed to show it (the thumbnail is), except for a follow-up.
        await write((await read()).map((row) => (row.id === item.id ? { ...row, guess } : row)));
      } catch (caught) {
        if (caught instanceof NetworkError) return;
        const problem = caught instanceof ApiError ? caught.message : 'The photo could not be read.';
        await write((await read()).map((row) => (row.id === item.id ? { ...row, problem } : row)));
      }
    }
  } finally {
    reading = false;
  }
}

/** The waiting photos, read as soon as there is a connection. */
export function useWaitingMealPhotos(): { items: WaitingPhoto[]; drop: (id: string) => Promise<void> } {
  const account = useOfflineAccount();
  const [items, setItems] = useState<WaitingPhoto[]>([]);
  const load = useCallback(() => void read().then(setItems), []);
  useEffect(() => {
    if (!account) return;
    load();
    listeners.add(load);
    const tryNow = () => void readWaitingPhotos();
    tryNow();
    window.addEventListener('online', tryNow);
    document.addEventListener('visibilitychange', tryNow);
    return () => {
      listeners.delete(load);
      window.removeEventListener('online', tryNow);
      document.removeEventListener('visibilitychange', tryNow);
    };
  }, [account, load]);
  return { items, drop: dropMealPhoto };
}
