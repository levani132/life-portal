/**
 * Sync health (issue #22): daily counts of what offline writes met at the server, developer
 * only. Content-free by construction: a row is a day, a metric, a bounded key and a count — no
 * account, path, body, food, exercise or weight. See docs/modules/offline.md and
 * docs/runbooks/offline-sync.md.
 */

export const SYNC_HEALTH_RANGES = [7, 30, 90] as const;
export type SyncHealthRange = (typeof SYNC_HEALTH_RANGES)[number];

/** How long a write waited on the device before reaching the server. */
export const SYNC_AGE_BUCKETS = ['under1m', 'under1h', 'under1d', 'under7d', 'under30d', 'older'] as const;
export type SyncAgeBucket = (typeof SYNC_AGE_BUCKETS)[number];

/**
 * - `writes`: writes that carried an `Idempotency-Key` (key `all`);
 * - `replays`: answered from the stored result without running again (key `all`);
 * - `refusals`: refused, by code (an allowlisted code, else `http_<status>`);
 * - `age`: how long the write had waited, by bucket;
 * - `storage`: what devices' own storage did (LP-359), by `STORAGE_EVENTS`, reported by the device.
 */
export type SyncHealthMetric = 'writes' | 'replays' | 'refusals' | 'age' | 'storage';

/**
 * LP-359, what a device's storage (IndexedDB) did:
 * - `stall`: it did not answer (a save, or the check when the app comes back);
 * - `direct`: so the save was sent straight to the server instead, and taken;
 * - `reload`: the app came back with it stuck, and the page reloaded itself;
 * - `stuckAfterReload`: it was still stuck after that reload (a page reload does not clear it).
 */
export const STORAGE_EVENTS = ['stall', 'direct', 'reload', 'stuckAfterReload'] as const;
export type StorageEvent = (typeof STORAGE_EVENTS)[number];

export interface SyncHealthCount {
  day: string;
  metric: SyncHealthMetric;
  key: string;
  count: number;
}

export interface SyncHealthTotals {
  writes: number;
  replays: number;
  refusals: Record<string, number>;
  ages: Partial<Record<SyncAgeBucket, number>>;
  storage: Partial<Record<StorageEvent, number>>;
}

/** `POST /sync-health/device`: a device's storage events since it last sent them, at most 50 each. */
export interface StorageEventsReport {
  storage: Partial<Record<StorageEvent, number>>;
}

export interface SyncHealthDay extends SyncHealthTotals {
  day: string;
}

/** `GET /sync-health?range=`. Days with nothing counted are left out. */
export interface SyncHealthReport {
  range: SyncHealthRange;
  from: string;
  to: string;
  days: SyncHealthDay[];
  totals: SyncHealthTotals;
}
