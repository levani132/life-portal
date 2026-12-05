'use client';

import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { NotificationsConfig } from '@life-portal/shared-types';
import { api } from './api';
import { actingPageId } from './identity';
import { nativePlatform, nativePluginAvailable } from './native';

/**
 * LP-134: notifications in the Android app, through Firebase, and (LP-186) in the iPhone app,
 * through Apple's push service: the same `LpPush` plugin on both. Like Web
 * Push, the permission is asked only from a tap (`enableNativePush`); every start re-sends the
 * current token without asking (`resyncNativePush`). The token addresses this phone, so it is kept
 * only on this phone (to forget it at sign-out) and on the server, never shown.
 */
type Permission = 'granted' | 'denied' | 'prompt';
interface LpPushPlugin {
  status(): Promise<{ configured: boolean; permission: Permission }>;
  /** `sandbox` (iPhone): a build from Xcode, whose token is for Apple's development service. */
  register(): Promise<{ permission: Permission; token?: string; sandbox?: boolean }>;
  token(): Promise<{ permission: Permission; token?: string; sandbox?: boolean }>;
  unregister(): Promise<void>;
  clear(options: { tag: string }): Promise<void>;
  /** iPhone only: the icon's number (Android draws its own from each notification). */
  badge(options: { count: number }): Promise<void>;
  addListener(event: 'tap', listener: (event: { url: string }) => void): Promise<PluginListenerHandle>;
  addListener(event: 'token', listener: (event: { token: string; sandbox?: boolean }) => void): Promise<PluginListenerHandle>;
}
const LpPush = registerPlugin<LpPushPlugin>('LpPush');

const TOKEN_KEY = 'lp.nativePushToken';
const DEVICE_KEY = 'lp.pushDeviceId';

/** The Android or iPhone app with the plugin (an older iPhone build has none). */
export function nativePushAvailable(): boolean {
  const platform = nativePlatform();
  return (platform === 'android' || platform === 'ios') && nativePluginAvailable('LpPush');
}

/** Whether the server can reach this app: Firebase for Android, APNs for the iPhone. */
export function nativePushReady(config: NotificationsConfig | undefined): boolean {
  return nativePlatform() === 'ios' ? !!config?.ios : !!config?.native;
}

const ios = () => nativePlatform() === 'ios';
const prefix = () => (ios() ? 'apns:' : 'fcm:');

export function nativePushStatus() {
  return LpPush.status();
}

function remember(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Only used to mark "This device" and to forget the token at sign-out.
  }
}

async function send(token: string, enable: boolean, sandbox?: boolean) {
  const { id } = await api.post<{ id: string }>('/notifications/devices/native', {
    platform: ios() ? 'apns' : 'fcm',
    token,
    label: ios() ? 'iPhone app' : 'Android app',
    enable,
    actingAs: actingPageId(),
    ...(ios() && sandbox ? { sandbox: true } : {}),
  });
  remember(DEVICE_KEY, id);
  remember(TOKEN_KEY, token);
}

/** MUST be called from a tap: may show the system's permission prompt. */
export async function enableNativePush(): Promise<NotificationPermission> {
  const answer = await LpPush.register();
  if (answer.token) await send(answer.token, true, answer.sandbox);
  return answer.permission === 'prompt' ? 'default' : answer.permission;
}

/** On every start: re-sends the current token if notifications are allowed; never asks. */
export async function resyncNativePush(): Promise<void> {
  if (!nativePushAvailable()) return;
  const { token, sandbox } = await LpPush.token();
  if (token) await send(token, false, sandbox);
}

/** Firebase or Apple replaced the token: the server's copy follows. */
export function onNativePushToken(): () => void {
  if (!nativePushAvailable()) return () => undefined;
  const handle = LpPush.addListener('token', ({ token, sandbox }) => void send(token, false, sandbox).catch(() => undefined));
  return () => void handle.then((h) => h.remove());
}

/** A tapped notification: its path, to open in the app. */
export function onNativePushTap(open: (path: string) => void): () => void {
  if (!nativePushAvailable()) return () => undefined;
  const handle = LpPush.addListener('tap', ({ url }) => {
    if (url.startsWith('/') && !url.startsWith('//')) open(url);
  });
  return () => void handle.then((h) => h.remove());
}

/** What the notification was about is open on screen (a chat): its notification goes. */
export function clearNativeNotification(tag: string): void {
  if (nativePushAvailable()) void LpPush.clear({ tag }).catch(() => undefined);
}

/** Sign-out: forget this phone on the server, then drop its token. Best-effort. */
export async function unregisterNativePush(): Promise<void> {
  if (!nativePushAvailable()) return;
  let token: string | null = null;
  try {
    token = window.localStorage.getItem(TOKEN_KEY);
  } catch {
    // Nothing kept.
  }
  if (token) await api.post('/notifications/devices/unregister', { endpoint: `${prefix()}${token}` }).catch(() => undefined);
  await LpPush.unregister().catch(() => undefined);
  remember(TOKEN_KEY, null);
  remember(DEVICE_KEY, null);
}

/** LP-186: the iPhone app's icon number (a browser uses the Badging API, Android its notifications). */
export function setNativeBadge(count: number): boolean {
  if (!nativePushAvailable() || !ios()) return false;
  void LpPush.badge({ count }).catch(() => undefined);
  return true;
}
