'use client';

import { createContext } from 'react';

/**
 * Which tab a query is read from, so pull-to-refresh refetches what is on screen and not the four
 * tabs kept mounted out of sight (`tab-host.tsx`). `useApi` registers its key under the nearest
 * scope; the shell and pages outside the tabs have none. Display only: a write still revalidates
 * what it touches wherever it is shown.
 */
export const RefreshScope = createContext<string | null>(null);

const mounted = new Map<string, Map<string, number>>();
let active: string | null = null;

/** Keys a pull skipped because they were out of sight; refetched when their tab opens. */
const stale = new Set<string>();

/** LP-156: when each tab was last left, so one long out of sight is refreshed on return. */
const leftAt = new Map<string, number>();
/** A tab away longer than this reads again when it opens (its reads do not refresh while hidden). */
export const STALE_AFTER_MS = 30_000;

/** The tab on screen; reads of other tabs do not refresh on their own (`useApi`). */
export function isRefreshScopeActive(scope: string | null): boolean {
  // Until the tab host has said which tab is shown, the first screen's reads go ahead.
  return !started || scope === null || scope === active;
}
let started = false;

/**
 * Returns the keys of the newly opened tab to refetch now: all of them the first time it opens or
 * when it was out of sight long enough to have missed a refresh; else those a pull skipped.
 */
export function setActiveRefreshScope(scope: string | null, now = Date.now()): string[] {
  if (scope === active) return [];
  // The first tab shown at start has already read (nothing was paused yet).
  if (!started) {
    started = true;
    active = scope;
    if (scope) leftAt.set(scope, now);
    return [];
  }
  if (active !== null) leftAt.set(active, now);
  active = scope;
  const keys = scope ? mounted.get(scope) : undefined;
  if (!scope || !keys) return [];
  // Opened for the first time (its reads waited, paused, while it was out of sight), or back after
  // long enough to have missed a refresh.
  const away = !leftAt.has(scope) || now - (leftAt.get(scope) ?? now) > STALE_AFTER_MS;
  const due = away ? [...keys.keys()] : [...stale].filter((key) => keys.has(key));
  for (const key of due) stale.delete(key);
  return due;
}

/** A pull left `key` alone. */
export function markStale(key: string) {
  stale.add(key);
}

/** Notes that a component in `scope` reads `key`; call the result when it stops. */
export function registerRefreshKey(scope: string | null, key: string): () => void {
  if (scope === null) return () => undefined;
  let keys = mounted.get(scope);
  if (!keys) mounted.set(scope, (keys = new Map()));
  keys.set(key, (keys.get(key) ?? 0) + 1);
  return () => {
    const count = (keys.get(key) ?? 1) - 1;
    if (count > 0) keys.set(key, count);
    else keys.delete(key);
  };
}

/**
 * Whether pull-to-refresh should refetch `key`: unless every reader of it sits in a tab that is
 * not on screen. A key nobody registered (the shell's, a page outside the tabs) is refreshed.
 */
export function onScreen(key: string): boolean {
  let hiddenOnly = false;
  for (const [scope, keys] of mounted) {
    if (!keys.has(key)) continue;
    if (scope === active) return true;
    hiddenOnly = true;
  }
  return !hiddenOnly;
}

/** For tests. */
export function resetRefreshScopes() {
  mounted.clear();
  stale.clear();
  leftAt.clear();
  active = null;
  started = false;
}
