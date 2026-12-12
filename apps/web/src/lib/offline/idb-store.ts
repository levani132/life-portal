import type { CacheEntry, CacheStore, OfflineDb, OutboxItem, OutboxStore } from './types';

/**
 * IndexedDB, written by hand (spec 027): two object stores and a dozen lines of promise
 * plumbing do not justify a dependency (constitution, Governance). One database per account,
 * `lp-offline:<userId>`, so accounts on one device never share or see each other's data.
 *
 * Versions: 1 creates `outbox` (keyPath `id`) and `cache` (keyPath `key`, index `touchedAt`).
 * A later version adds its migration in `upgrade` below, keyed on `oldVersion`.
 */
const VERSION = 1;
export const dbName = (userId: string) => `lp-offline:${userId}`;

const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const finished = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });

function upgrade(db: IDBDatabase, oldVersion: number) {
  if (oldVersion < 1) {
    db.createObjectStore('outbox', { keyPath: 'id' });
    db.createObjectStore('cache', { keyPath: 'key' }).createIndex('touchedAt', 'touchedAt');
  }
}

export function idbAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

/**
 * LP-166: how long one storage operation may take. iOS's web view can leave IndexedDB without an
 * answer after the app comes back from the background (no error, no result, ever), which left
 * "Starting…" on a workout forever. Past this, the connection is replaced once and the operation
 * tried again; if that does not answer either, it fails with an error the person can see.
 */
const OP_TIMEOUT_MS = 4000;
const OPEN_TIMEOUT_MS = 8000;
/**
 * LP-359: once a reconnect has not answered either, the storage counts as stuck. Each operation
 * then gets this long, without waiting for a reconnect (one runs in the background), so a save
 * falls back to sending directly in about a second rather than sixteen.
 */
const STUCK_TIMEOUT_MS = 1500;

export class StorageNotAnswering extends Error {
  constructor() {
    super("This phone's storage is not answering. Close the app completely and open it again.");
    this.name = 'StorageNotAnswering';
  }
}

const within = <T>(promise: Promise<T>, ms: number): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new StorageNotAnswering()), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });

function connect(userId: string): Promise<IDBDatabase> {
  const open = indexedDB.open(dbName(userId), VERSION);
  open.onupgradeneeded = (event) => upgrade(open.result, event.oldVersion);
  const opened = done(open);
  // One that answers after we gave up is closed, not leaked.
  return within(opened, OPEN_TIMEOUT_MS).catch((error: unknown) => {
    void opened.then((late) => late.close()).catch(() => undefined);
    throw error;
  });
}

/** A connection lost under us (iOS) or closed by another tab's upgrade. */
export const lostConnection = (error: unknown) =>
  error instanceof StorageNotAnswering || (error instanceof DOMException && (error.name === 'InvalidStateError' || error.name === 'UnknownError'));

export async function openIdb(userId: string): Promise<OfflineDb> {
  let db = await connect(userId);
  let closed = false;
  const watch = (current: IDBDatabase) => {
    // Another tab upgrading the schema: let it, and reconnect on next use.
    current.onversionchange = () => current.close();
  };
  watch(db);
  let reconnecting: Promise<IDBDatabase> | null = null;
  const reconnect = (stale: IDBDatabase) => {
    if (db !== stale) return Promise.resolve(db);
    reconnecting ??= connect(userId)
      .then((fresh) => {
        try {
          stale.close();
        } catch {
          // Already gone.
        }
        db = fresh;
        watch(fresh);
        return fresh;
      })
      .finally(() => {
        reconnecting = null;
      });
    return reconnecting;
  };

  let stuck = false;
  const attempt = <T>(op: (current: IDBDatabase) => Promise<T>, current: IDBDatabase, ms: number) =>
    within(Promise.resolve().then(() => op(current)), ms).then((value) => {
      stuck = false;
      return value;
    });

  /**
   * Runs an operation with a time limit; a lost connection is replaced once and tried again. If
   * that does not answer either the storage is stuck (LP-359): later operations fail fast while
   * a reconnect is tried behind them, and the first one that answers ends it.
   */
  const guard = async <T>(op: (current: IDBDatabase) => Promise<T>): Promise<T> => {
    if (closed) throw new DOMException('The database is closed.', 'InvalidStateError');
    const current = db;
    if (stuck) {
      try {
        return await attempt(op, current, STUCK_TIMEOUT_MS);
      } catch (error) {
        if (lostConnection(error)) void reconnect(current).catch(() => undefined);
        throw error;
      }
    }
    try {
      return await attempt(op, current, OP_TIMEOUT_MS);
    } catch (error) {
      if (!lostConnection(error)) throw error;
      try {
        return await attempt(op, await reconnect(current), OP_TIMEOUT_MS);
      } catch (again) {
        if (lostConnection(again)) stuck = true;
        throw again;
      }
    }
  };

  const run = <T>(store: 'outbox' | 'cache', mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) =>
    guard(async (current) => {
      const tx = current.transaction(store, mode);
      const result = done(fn(tx.objectStore(store)));
      await finished(tx);
      return result;
    });

  /** Deletes cache rows through the `touchedAt` index, oldest first, while `more()` says so. */
  const sweep = (range: IDBKeyRange | undefined, more: () => boolean) =>
    guard(async (current) => {
      const tx = current.transaction('cache', 'readwrite');
      const index = tx.objectStore('cache').index('touchedAt');
      let removed = 0;
      await new Promise<void>((resolve, reject) => {
        const cursor = index.openCursor(range);
        cursor.onsuccess = () => {
          const at = cursor.result;
          if (!at || !more()) return resolve();
          at.delete();
          removed++;
          at.continue();
        };
        cursor.onerror = () => reject(cursor.error);
      });
      await finished(tx);
      return removed;
    });

  const outbox: OutboxStore = {
    all: async () => ((await run('outbox', 'readonly', (s) => s.getAll())) as OutboxItem[]).sort((a, b) => a.seq - b.seq),
    put: async (item) => void (await run('outbox', 'readwrite', (s) => s.put(item))),
    remove: async (id) => void (await run('outbox', 'readwrite', (s) => s.delete(id))),
  };

  const cache: CacheStore = {
    get: async (key) => (await run('cache', 'readonly', (s) => s.get(key))) as CacheEntry | undefined,
    put: async (entry) => void (await run('cache', 'readwrite', (s) => s.put(entry))),
    remove: async (key) => void (await run('cache', 'readwrite', (s) => s.delete(key))),
    prune: (before) => sweep(IDBKeyRange.upperBound(before, true), () => true),
    trim: async (max) => {
      const total = (await run('cache', 'readonly', (s) => s.count())) as number;
      let extra = total - max;
      if (extra <= 0) return 0;
      return sweep(undefined, () => extra-- > 0);
    },
    count: async () => run('cache', 'readonly', (s) => s.count()),
  };

  return {
    outbox,
    cache,
    probe: () => cache.count().then(
      () => true,
      () => false,
    ),
    close: () => {
      closed = true;
      db.close();
    },
  };
}

/** Deletes an account's database. Resolves even when another tab still holds it open (it closes on `versionchange`). */
export function deleteIdb(userId: string): Promise<void> {
  if (!idbAvailable()) return Promise.resolve();
  return new Promise((resolve) => {
    const request = indexedDB.deleteDatabase(dbName(userId));
    request.onsuccess = () => resolve();
    request.onerror = () => resolve();
    request.onblocked = () => resolve();
  });
}
