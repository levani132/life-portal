'use client';

import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { nativePluginAvailable } from './native';

/**
 * LP-78: in the native app, your own wallpaper photo is kept in the app's cache folder, so the
 * app's first frame draws it from the phone instead of waiting for the network (its link is signed
 * per read, so the browser cache never helps). Only your own wallpaper, never anyone else's (their
 * photos are never copied to the device, #20), only in the app, and deleted on sign-out
 * (`forgetWallpaper`). The presets ship inside the app already.
 *
 * `lp.wallpaper.kept` holds which picture the file is (its address without the signature) and
 * where it is; never the picture itself.
 */
const KEY = 'lp.wallpaper.kept';
const PATH = 'wallpaper/own';

interface Kept {
  /** The picture's address without its signature (`keyOf` in portal-wallpaper.tsx). */
  key: string;
  /** The file's native address. */
  uri: string;
}

function read(): Kept | null {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Kept | null;
    return kept && typeof kept.key === 'string' && typeof kept.uri === 'string' ? kept : null;
  } catch {
    return null;
  }
}

const usable = () => nativePluginAvailable('Filesystem');

/** The kept copy of this picture as an address the web view can draw, if there is one. */
export function keptWallpaper(key: string): string | undefined {
  if (!usable()) return undefined;
  const kept = read();
  return kept?.key === key ? Capacitor.convertFileSrc(kept.uri) : undefined;
}

let saving: string | null = null;

/** Keeps your own wallpaper (`url`, signed) as the file for `key`, replacing the one kept before. */
export async function keepWallpaper(key: string, url: string): Promise<void> {
  if (!usable() || read()?.key === key || saving === key) return;
  saving = key;
  try {
    const response = await CapacitorHttp.get({ url, responseType: 'blob' });
    if (response.status !== 200 || typeof response.data !== 'string') return;
    const { Filesystem, Directory } = await import('@capacitor/filesystem');
    // A new name per picture, so an image the web view already holds is never swapped underneath it.
    const path = `${PATH}-${Date.now()}.jpg`;
    const written = await Filesystem.writeFile({ path, data: response.data, directory: Directory.Cache, recursive: true });
    const previous = read();
    localStorage.setItem(KEY, JSON.stringify({ key, uri: written.uri } satisfies Kept));
    if (previous) await Filesystem.deleteFile({ path: previous.uri }).catch(() => undefined);
  } catch {
    // No connection, or no room: the network keeps drawing it, and the next start tries again.
  } finally {
    saving = null;
  }
}

/** Sign-out: the file and its record go. */
export async function forgetWallpaper(): Promise<void> {
  const kept = read();
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing kept */
  }
  if (!kept || !usable()) return;
  try {
    const { Filesystem } = await import('@capacitor/filesystem');
    await Filesystem.deleteFile({ path: kept.uri });
  } catch {
    /* already gone */
  }
}
