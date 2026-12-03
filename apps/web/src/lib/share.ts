'use client';

import { nativePlatform } from './native';

/**
 * LP-141: the phone's own share sheet. In the app it is the system's (`@capacitor/share`), which
 * Android's web view lacks entirely; on the website, the Web Share API where the browser has it.
 * `unavailable` means the caller should fall back to copying or downloading.
 */
export type ShareResult = 'shared' | 'cancelled' | 'unavailable';

function pluginAvailable(name: string): boolean {
  const capacitor = (window as Window & { Capacitor?: { isPluginAvailable?: (plugin: string) => boolean } }).Capacitor;
  return Boolean(capacitor?.isPluginAvailable?.(name));
}

const cancelled = (error: unknown) => {
  const text = `${(error as Error)?.name ?? ''} ${(error as Error)?.message ?? ''}`;
  return /abort|cancel/i.test(text);
};

/** Whether a link can go to a share sheet here. */
export function canShareLink(): boolean {
  if (typeof window === 'undefined') return false;
  if (nativePlatform() && pluginAvailable('Share')) return true;
  return typeof navigator !== 'undefined' && !!navigator.share;
}

export async function shareLink(input: { title: string; url: string }): Promise<ShareResult> {
  if (nativePlatform() && pluginAvailable('Share')) {
    try {
      const { Share } = await import('@capacitor/share');
      await Share.share({ title: input.title, url: input.url, dialogTitle: input.title });
      return 'shared';
    } catch (error) {
      return cancelled(error) ? 'cancelled' : 'unavailable';
    }
  }
  if (typeof navigator === 'undefined' || !navigator.share) return 'unavailable';
  try {
    await navigator.share(input);
    return 'shared';
  } catch (error) {
    return (error as Error).name === 'AbortError' ? 'cancelled' : 'unavailable';
  }
}

/**
 * A file (a share image) to the share sheet. In the app it is written to the app's cache first,
 * because the system sheet takes a file, not a blob; the copy is replaced by the next one.
 */
export async function shareFile(file: File, title: string): Promise<ShareResult> {
  if (nativePlatform() && pluginAvailable('Share') && pluginAvailable('Filesystem')) {
    try {
      const [{ Filesystem, Directory }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
      const written = await Filesystem.writeFile({ path: `share/${file.name}`, data: await base64(file), directory: Directory.Cache, recursive: true });
      await Share.share({ title, files: [written.uri], dialogTitle: title });
      return 'shared';
    } catch (error) {
      return cancelled(error) ? 'cancelled' : 'unavailable';
    }
  }
  if (typeof navigator === 'undefined' || !navigator.canShare?.({ files: [file] })) return 'unavailable';
  try {
    await navigator.share({ files: [file], title });
    return 'shared';
  } catch (error) {
    // NotAllowedError: the tap's permission ran out. The caller saves it instead.
    return (error as Error).name === 'AbortError' ? 'cancelled' : 'unavailable';
  }
}

async function base64(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}
