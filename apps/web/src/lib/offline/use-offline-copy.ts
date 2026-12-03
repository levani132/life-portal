'use client';

import { useEffect, useState } from 'react';
import { NetworkError } from '../api';
import { offlineCache, useOfflineAccount } from './runtime';

/**
 * A read that still has something to show without a connection (spec 027). Every successful
 * answer is kept under `key` (an allowlisted cache key, so money data cannot be), and when the
 * request gets no answer at all the kept copy is returned with `offlineCopy: true`, for the UI to
 * label. A refusal from the server (any `ApiError`) is not hidden behind an old copy.
 */
export function useOfflineCopy<T>(
  key: string,
  result: { data?: T; error?: unknown },
  options: {
    /**
     * LP-147: also show the kept copy while the first answer is on its way, not only without a
     * connection, so the screen is drawn at once on start and refreshed when the answer arrives.
     */
    startup?: boolean;
    /** What of an answer may be kept (a cut-down copy); `undefined` keeps nothing. */
    keep?: (data: T) => T | undefined;
    /** LP-137: false when the caller writes the copy itself (a feed keeps every page it loaded). */
    write?: boolean;
  } = {},
): { data?: T; offlineCopy: boolean; looking: boolean; startupCopy: boolean } {
  const account = useOfflineAccount();
  const [copy, setCopy] = useState<{ account: string; value: T } | undefined>();
  const [looked, setLooked] = useState<string | null>(null);
  const keep = options.keep;
  const write = options.write ?? true;

  useEffect(() => {
    const cache = offlineCache();
    if (!write || !account || !cache || result.data === undefined) return;
    const kept = keep ? keep(result.data) : result.data;
    void (kept === undefined ? cache.remove(key) : cache.put(key, kept)).catch(() => undefined);
  }, [account, key, result.data, keep, write]);

  const unreachable = result.error instanceof NetworkError;
  const waiting = !!options.startup && result.data === undefined && !result.error;
  useEffect(() => {
    const cache = offlineCache();
    if (!account || !cache || !(unreachable || waiting)) return;
    let live = true;
    void cache
      .get<T>(key)
      .then((value) => {
        if (live && value !== undefined) setCopy({ account, value });
      })
      .catch(() => undefined)
      .finally(() => {
        if (live) setLooked(account);
      });
    return () => {
      live = false;
    };
  }, [account, key, unreachable, waiting]);

  if (result.data !== undefined) return { data: result.data, offlineCopy: false, looking: false, startupCopy: false };
  // Never another account's copy, even for one render.
  if (unreachable && copy && copy.account === account) return { data: copy.value, offlineCopy: true, looking: false, startupCopy: false };
  if (waiting && copy && copy.account === account) return { data: copy.value, offlineCopy: false, looking: false, startupCopy: true };
  // No answer and the device not yet checked: worth a moment before showing an error.
  const looking = unreachable && !!account && looked !== account;
  return { data: undefined, offlineCopy: false, looking, startupCopy: false };
}
