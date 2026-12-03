'use client';

import { useEffect } from 'react';
import { registerPlugin } from '@capacitor/core';
import { API_URL, api } from './api';
import { nativePluginAvailable } from './native';
import { outboxItems, subscribeOutbox } from './offline/runtime';
import { POST_DRAFT_KIND } from './offline/post-drafts';
import type { OutboxItem } from './offline/types';

/**
 * LP-138: the outbox, sent by the phone while the app is closed. The page keeps a copy of what is
 * waiting on the phone (`LpOutbox.mirror`) and gives it a key tied to this sign-in
 * (`POST /sync/device-key`); when the connection returns, iOS (BGTaskScheduler) or Android
 * (WorkManager) wakes the app's native side, which trades the key for a ten-minute token that
 * may only send Training, Food and Social writes, and sends them in order with their own
 * `Idempotency-Key`. When the app opens again, the outbox sends what it still has: anything the
 * phone already sent is answered from the server's replay, so nothing is sent twice. A write the
 * server refuses stays for the app's sync sheet, and the phone says so with a notification.
 */
export interface MirroredWrite {
  id: string;
  method: string;
  path: string;
  body?: unknown;
  createdAt: number;
}

interface LpOutboxPlugin {
  setKey(options: { tokenUrl: string; apiBase: string; key: string; userId: string }): Promise<void>;
  mirror(options: { userId: string; items: MirroredWrite[] }): Promise<void>;
  clear(): Promise<void>;
}

const LpOutbox = registerPlugin<LpOutboxPlugin>('LpOutbox');

/**
 * What the phone may send on its own: the waiting writes in order, up to the first it may not
 * (a post draft, whose photos have their own sender, or one that needs the person: refused,
 * held, signed out), because nothing may overtake an earlier write. Pure, tested.
 */
export function mirrorable(items: readonly OutboxItem[]): MirroredWrite[] {
  const out: MirroredWrite[] = [];
  for (const item of [...items].sort((a, b) => a.seq - b.seq)) {
    if (item.state !== 'pending' || item.kind === POST_DRAFT_KIND) break;
    out.push({ id: item.id, method: item.method, path: item.path, ...(item.body !== undefined ? { body: item.body } : {}), createdAt: item.createdAt });
  }
  return out;
}

/** Mounted by the shell: in the app, keeps the phone's copy of the outbox and its key. */
export function useNativeOutbox(userId: string | undefined) {
  useEffect(() => {
    if (!userId || !nativePluginAvailable('LpOutbox')) return;
    let live = true;
    let last = '';
    const push = () => {
      const items = mirrorable(outboxItems());
      const ids = items.map((item) => item.id).join(',');
      if (ids === last) return;
      last = ids;
      void LpOutbox.mirror({ userId, items }).catch(() => undefined);
    };
    push();
    const stop = subscribeOutbox(push);
    // The key belongs to this sign-in; asked on each start, so one that ended with its session
    // (signed out elsewhere, a new password) is replaced the next time the app opens.
    void api
      .post<{ key: string }>('/sync/device-key')
      .then(async ({ key }) => {
        if (!live) return;
        await LpOutbox.setKey({ tokenUrl: `${API_URL}/sync/token`, apiBase: API_URL, key, userId });
        // The phone takes a copy only for the account it holds a key for: send it now.
        last = '';
        push();
      })
      .catch(() => undefined);

    return () => {
      live = false;
      stop();
    };
  }, [userId]);
}

/** Sign-out: the phone forgets the key and everything it was holding to send. */
export async function clearNativeOutbox(): Promise<void> {
  if (nativePluginAvailable('LpOutbox')) await LpOutbox.clear().catch(() => undefined);
}
