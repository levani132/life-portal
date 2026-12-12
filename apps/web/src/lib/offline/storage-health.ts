import { STORAGE_EVENTS, type StorageEvent } from '@life-portal/shared-types';

/**
 * LP-359: what this device's storage did, kept until the server has counted it. When iOS leaves
 * IndexedDB without an answer after the app comes back from the background, saves are sent
 * straight to the server, and the page reloads itself when nothing is being edited. These counts
 * say how often that happens (`POST /sync-health/device`, developer's sync-health page).
 *
 * Counts only, for the device rather than an account, in `localStorage` so a reload does not
 * lose them. Never add an account, a path or anything written.
 */
const EVENTS_KEY = 'lp.storage-events';
/** When this tab last reloaded itself for a stuck storage (session storage: this tab only). */
const RELOADED_KEY = 'lp.storage-reloaded-at';
/** At most one reload in this long, so a storage that stays stuck never loops the page. */
export const RELOAD_GAP_MS = 5 * 60 * 1000;
/** A send carries at most this many of each event; the server refuses more. */
export const STORAGE_EVENTS_MAX = 50;

export type StorageCounts = Partial<Record<StorageEvent, number>>;

type KeyValue = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Whatever was stored, kept only where it is a known event with a whole positive count. */
export function readCounts(raw: string | null): StorageCounts {
  let parsed: unknown;
  try {
    parsed = raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
  const counts: StorageCounts = {};
  if (!parsed || typeof parsed !== 'object') return counts;
  for (const event of STORAGE_EVENTS) {
    const value = (parsed as Record<string, unknown>)[event];
    if (Number.isInteger(value) && (value as number) > 0) counts[event] = Math.min(value as number, STORAGE_EVENTS_MAX);
  }
  return counts;
}

export function noteStorageEvent(event: StorageEvent, storage: KeyValue | undefined = local()): void {
  if (!storage) return;
  try {
    const counts = readCounts(storage.getItem(EVENTS_KEY));
    counts[event] = Math.min((counts[event] ?? 0) + 1, STORAGE_EVENTS_MAX);
    storage.setItem(EVENTS_KEY, JSON.stringify(counts));
  } catch {
    // Storage full or refused: a count is not worth an error.
  }
}

/** Sends what is counted and forgets it once the server took it. Never throws. */
export async function flushStorageEvents(send: (counts: StorageCounts) => Promise<unknown>, storage: KeyValue | undefined = local()): Promise<void> {
  if (!storage) return;
  try {
    const counts = readCounts(storage.getItem(EVENTS_KEY));
    if (!Object.keys(counts).length) return;
    await send(counts);
    // Events noted while it was sending stay for next time.
    const now = readCounts(storage.getItem(EVENTS_KEY));
    for (const event of STORAGE_EVENTS) {
      const left = (now[event] ?? 0) - (counts[event] ?? 0);
      if (left > 0) now[event] = left;
      else delete now[event];
    }
    if (Object.keys(now).length) storage.setItem(EVENTS_KEY, JSON.stringify(now));
    else storage.removeItem(EVENTS_KEY);
  } catch {
    // Offline or refused: tried again next time.
  }
}

/** Whether this tab reloaded itself for a stuck storage within `RELOAD_GAP_MS`. */
export function reloadedRecently(now: number, storage: KeyValue | undefined = session()): boolean {
  const at = Number(storage?.getItem(RELOADED_KEY));
  return Number.isFinite(at) && at > 0 && now - at < RELOAD_GAP_MS;
}

export function markReloaded(now: number, storage: KeyValue | undefined = session()): void {
  try {
    storage?.setItem(RELOADED_KEY, String(now));
  } catch {
    // Without the mark the gap cannot be kept, so no reload.
  }
}

/** Screens where a reload would throw away something being made: a post, a photo, a meal guess. */
const MAKING = /^\/(new|log)(\/|$)/;

/**
 * Whether reloading the page now loses nothing the person is doing: no dialog open, no field
 * focused, no text box with anything in it, not making a post or a photo.
 */
export function reloadIsSafe(doc: Document, path: string): boolean {
  if (MAKING.test(path)) return false;
  if (doc.querySelector('[role="dialog"], dialog[open]')) return false;
  const active = doc.activeElement;
  if (active && (active.matches('input, textarea, select') || (active as HTMLElement).isContentEditable)) return false;
  for (const box of doc.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>('textarea, input[type="text"], input[type="search"], input:not([type])')) {
    // A filled box may be a saved value rather than a draft (React keeps `defaultValue` in step,
    // so the two cannot be told apart): either way the reload waits, and saves still go direct.
    if (box.value.trim() !== '' && !box.readOnly && !box.disabled) return false;
  }
  return true;
}

function local(): KeyValue | undefined {
  try {
    return typeof window !== 'undefined' ? window.localStorage : undefined;
  } catch {
    return undefined;
  }
}

function session(): KeyValue | undefined {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : undefined;
  } catch {
    return undefined;
  }
}
