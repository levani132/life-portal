'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { api, externalApiUrl, tokens } from './api';

/**
 * Live updates: one websocket per open app to the API (`/api/live`, `apps/api/src/live/live.ts`).
 * It says only what changed (`chat` with a conversation id, `activity` for the bell); screens then
 * read through the normal routes. Connected while the app is visible and signed in, closed when it
 * is hidden (a hidden app gets push notifications instead), and reconnected with a growing pause.
 *
 * The website reaches the API through Vercel's `/api`, which cannot carry a websocket, so the
 * socket goes straight to the API's own address (`externalApiUrl`), in the app and on the website.
 * Screens keep a slower poll while it is down, so nothing depends on it being up.
 */
export type LiveEvent =
  | { type: 'chat'; conversationId: string }
  | { type: 'activity' }
  /** (Re)connected: whatever happened while it was down, screens read again once. */
  | { type: 'resync' };

type Status = 'off' | 'connecting' | 'live';

let status: Status = 'off';
let socket: WebSocket | null = null;
let account: string | null = null;
let retry = 0;
let retryTimer: number | undefined;
const listeners = new Set<(event: LiveEvent) => void>();
const statusListeners = new Set<() => void>();

function setStatus(next: Status) {
  if (status === next) return;
  status = next;
  for (const listener of statusListeners) listener();
}

export function liveUrl(base = externalApiUrl()): string {
  return `${base.replace(/^http/, 'ws')}/live`;
}

/** The pause before the n-th reconnect: 1, 2, 4 … 30 s, with some spread. Pure. */
export function reconnectDelay(attempt: number, random = Math.random()): number {
  return Math.round(Math.min(30_000, 1000 * 2 ** attempt) * (0.75 + random * 0.5));
}

async function open() {
  if (socket || !account || document.visibilityState !== 'visible' || typeof WebSocket === 'undefined') return;
  setStatus('connecting');
  // After a reload on the website the access token is only in memory once a request refreshed it.
  if (!tokens.access) await api.get('/auth/me').catch(() => undefined);
  const token = tokens.access;
  if (!token || !account) {
    setStatus('off');
    return schedule();
  }
  let ws: WebSocket;
  try {
    ws = new WebSocket(liveUrl());
  } catch {
    setStatus('off');
    return schedule();
  }
  socket = ws;
  ws.onopen = () => ws.send(JSON.stringify({ type: 'auth', token }));
  ws.onmessage = (message) => {
    let event: { type?: string; conversationId?: string };
    try {
      event = JSON.parse(String(message.data)) as typeof event;
    } catch {
      return;
    }
    if (event.type === 'ready') {
      retry = 0;
      setStatus('live');
      // Anything that happened while it was down: screens read again once.
      for (const listener of listeners) listener({ type: 'resync' });
      return;
    }
    if (event.type === 'chat' && typeof event.conversationId === 'string') for (const listener of listeners) listener({ type: 'chat', conversationId: event.conversationId });
    else if (event.type === 'activity') for (const listener of listeners) listener({ type: 'activity' });
  };
  ws.onclose = () => {
    if (socket === ws) socket = null;
    setStatus('off');
    schedule();
  };
}

function schedule() {
  window.clearTimeout(retryTimer);
  if (!account || document.visibilityState !== 'visible') return;
  retryTimer = window.setTimeout(() => void open(), reconnectDelay(retry++));
}

function close() {
  window.clearTimeout(retryTimer);
  const ws = socket;
  socket = null;
  ws?.close();
  setStatus('off');
}

const onVisibility = () => {
  if (document.visibilityState === 'visible') {
    retry = 0;
    void open();
  } else close();
};

/** Mounted once by the shell for the signed-in account; ends on sign-out. */
export function startLive(userId: string): () => void {
  account = userId;
  retry = 0;
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('online', onVisibility);
  void open();
  return () => {
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('online', onVisibility);
    account = null;
    close();
  };
}

/** Whether the socket is up: screens poll slowly while it is, as before while it is not. */
export function useLiveConnected(): boolean {
  return useSyncExternalStore(
    (listener) => {
      statusListeners.add(listener);
      return () => statusListeners.delete(listener);
    },
    () => status === 'live',
    () => false,
  );
}

/** Calls `handler` for each live event while mounted. */
export function useLiveEvents(handler: (event: LiveEvent) => void) {
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => {
    const listener = (event: LiveEvent) => latest.current(event);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
}
