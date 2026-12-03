'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { api } from './api';
import { sendLive, useLiveEvents } from './live';

/**
 * Who of the people you chat with is online, and who is typing to you (live presence). Only
 * between two people who both show it ("Show when I'm online", Settings → Privacy); hiding it means
 * you show neither and see neither. Held in memory only, never kept on the device.
 */
const TYPING_SHOWN_MS = 5000;
const TYPING_SENT_EVERY_MS = 2500;

let online = new Set<string>();
let show: boolean | undefined;
const typingUntil = new Map<string, number>();
const listeners = new Set<() => void>();
let version = 0;
const changed = () => {
  version += 1;
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const snapshot = () => version;

export async function loadPresence(): Promise<void> {
  try {
    const answer = await api.get<{ show: boolean; online: string[] }>('/messages/presence');
    show = answer.show;
    online = new Set(answer.online);
    changed();
  } catch {
    /* offline or no messages: nothing shown */
  }
}

export async function setShowOnline(next: boolean): Promise<void> {
  const answer = await api.put<{ show: boolean; online: string[] }>('/messages/online', { show: next });
  show = answer.show;
  online = new Set(answer.online);
  if (!answer.show) typingUntil.clear();
  changed();
}

/** The shell's: keeps the store in step with the socket. */
export function usePresenceBridge(enabled: boolean) {
  useEffect(() => {
    if (enabled) void loadPresence();
  }, [enabled]);
  useLiveEvents((event) => {
    if (!enabled) return;
    if (event.type === 'resync') void loadPresence();
    else if (event.type === 'presence') {
      if (event.online) online.add(event.userId);
      else online.delete(event.userId);
      changed();
    } else if (event.type === 'typing') {
      typingUntil.set(event.conversationId, Date.now() + TYPING_SHOWN_MS);
      changed();
      window.setTimeout(changed, TYPING_SHOWN_MS + 50);
    } else if (event.type === 'chat') {
      // Their message arrived: they are no longer typing it.
      if (typingUntil.delete(event.conversationId)) changed();
    }
  });
}

export function useIsOnline(userId: string | undefined): boolean {
  useSyncExternalStore(subscribe, snapshot, () => 0);
  return !!userId && online.has(userId);
}

export function useIsTyping(conversationId: string): boolean {
  useSyncExternalStore(subscribe, snapshot, () => 0);
  return (typingUntil.get(conversationId) ?? 0) > Date.now();
}

/** Whether this person shows when they are online (undefined until known). */
export function useShowOnline(): boolean | undefined {
  useSyncExternalStore(subscribe, snapshot, () => 0);
  return show;
}

const lastSent = new Map<string, number>();

/** Tells the other member you are typing, at most every 2.5 s; nothing if you hide it. */
export function typingIn(conversationId: string) {
  if (show === false) return;
  const now = Date.now();
  if (now - (lastSent.get(conversationId) ?? 0) < TYPING_SENT_EVERY_MS) return;
  lastSent.set(conversationId, now);
  sendLive({ type: 'typing', conversationId });
}

/** Sign-out: nothing of the last account stays. */
export function forgetPresence() {
  online = new Set();
  show = undefined;
  typingUntil.clear();
  lastSent.clear();
  changed();
}
