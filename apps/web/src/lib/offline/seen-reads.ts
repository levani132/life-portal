import type { OfflineModule } from './types';

/**
 * LP-137: in the iPhone and Android apps, every read of Training, Food and Social that was seen is
 * kept on the phone (owner's decision of 2026-12-03, other people's posts and messages included),
 * so a screen already visited opens without a connection. Money, banking, investments, work,
 * settings and admin stay online-only: their paths match nothing here. A search is never kept.
 * The website keeps its narrower list (`reads.ts`); this applies only inside the app.
 */
const MODULE_OF: [RegExp, OfflineModule][] = [
  [/^\/(training|programmes|tournaments)(\/|\?|$)/, 'training'],
  [/^\/(nutrition|ai)(\/|\?|$)/, 'nutrition'],
  [/^\/(posts|social|messages|notifications|badges|follows|pages)(\/|\?|$)/, 'social'],
];

/** Searches, and the lock screen's key: never worth a copy. */
const NEVER = /[?&](q|query|search)=|^\/training\/live-workout|^\/ai\/chat\/.*\/stream/;

export function seenReadKey(path: string): string | undefined {
  if (NEVER.test(path)) return undefined;
  for (const [pattern, module] of MODULE_OF) if (pattern.test(path)) return `${module}:read:${path}`;
  return undefined;
}

/**
 * What of an answer is kept. A profile's widgets are dropped: a shared widget can show money,
 * which never stays on a device.
 */
export function keptSeen<T>(data: T): T {
  // Emptied, not removed: a kept copy is drawn by the same screens as the fresh answer, and a
  // missing list crashed the profile (2026-12-03).
  if (data && typeof data === 'object' && !Array.isArray(data) && Array.isArray((data as Record<string, unknown>)['widgets'])) {
    return { ...(data as Record<string, unknown>), widgets: [], widgetsWithheld: true } as T;
  }
  return data;
}
