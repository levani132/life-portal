import { CACHE_SCHEMA } from './schema';
import { CACHE_SHELL_KEYS, offlineModuleOf, type CacheStore } from './types';

/** Unused cached reads are dropped after this (decision 2026-11-14): the refresh-token lifetime. */
export const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/**
 * LP-137: at most this many kept reads per account. The app keeps every screen seen in Training,
 * Food and Social, so the least recently used go first once there are more.
 */
export const CACHE_MAX_ENTRIES = 800;

/**
 * Cached reads for offline use (spec 027). Keys are `<module>:<what>`, and only the modules in
 * `OFFLINE_MODULES` may write: money, banking, investments and work are online-only, and a key
 * for them throws rather than being stored. Reading or writing an entry refreshes it; anything
 * untouched for 30 days is pruned when the account's store opens.
 */
export class OfflineCache {
  constructor(
    private readonly store: CacheStore,
    private readonly now: () => number = Date.now,
  ) {}

  private check(key: string) {
    if (!offlineModuleOf(key) && !(CACHE_SHELL_KEYS as readonly string[]).includes(key)) throw new Error(`"${key}" may not be stored on this device.`);
  }

  async get<V>(key: string): Promise<V | undefined> {
    return (await this.getEntry<V>(key))?.value;
  }

  /** The kept value and when it was fetched (LP-137: "last updated"). */
  async getEntry<V>(key: string): Promise<{ value: V; savedAt: number } | undefined> {
    this.check(key);
    const entry = await this.store.get(key);
    if (!entry) return undefined;
    // Spec 034: a copy in another shape is only a copy: drop it, the server has the original.
    if (entry.touchedAt < this.now() - CACHE_TTL_MS || (entry.schema ?? 1) !== CACHE_SCHEMA) {
      await this.store.remove(key);
      return undefined;
    }
    await this.store.put({ ...entry, touchedAt: this.now() });
    return { value: entry.value as V, savedAt: entry.savedAt ?? entry.touchedAt };
  }

  async put<V>(key: string, value: V): Promise<void> {
    this.check(key);
    const now = this.now();
    await this.store.put({ key, value, touchedAt: now, schema: CACHE_SCHEMA, savedAt: now });
  }

  remove(key: string): Promise<void> {
    this.check(key);
    return this.store.remove(key);
  }

  async prune(): Promise<number> {
    const old = await this.store.prune(this.now() - CACHE_TTL_MS);
    return old + (await this.store.trim(CACHE_MAX_ENTRIES));
  }

  count(): Promise<number> {
    return this.store.count();
  }
}
