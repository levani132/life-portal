'use client';

import { Capacitor, registerPlugin } from '@capacitor/core';
import { nativePlatform, nativePluginAvailable } from './native';

/**
 * LP-179: the phone's own camera screen (`LpCameraPlugin.swift`, `LpCameraActivity.kt`), for
 * progress photos. It answers with the photo as a JPEG data URL (taken, or chosen from the library
 * in the camera), or nothing when the person closed it or refused the camera. The photo is turned
 * into a Blob here, without `fetch`, which the page's CSP keeps off `data:` addresses.
 */
interface LpCameraPlugin {
  capture(options: {
    title: string;
    hint: string;
    guideUrl?: string;
    overlay?: string;
    facing: 'user' | 'environment';
    timer: number;
    guideOpacity: number;
  }): Promise<{ result: 'photo' | 'cancel' | 'denied'; dataUrl?: string }>;
  pickPhotos(options: { limit: number; videos?: boolean }): Promise<{
    photos: string[];
    /** LP-181: in order; a video is a file the page reads through Capacitor's file address. */
    items?: { kind: 'image' | 'video'; dataUrl?: string; path?: string; type?: string }[];
  }>;
}

const LpCamera = registerPlugin<LpCameraPlugin>('LpCamera');

export async function openNativeCamera(options: Parameters<LpCameraPlugin['capture']>[0]): Promise<Blob | null> {
  const answer = await LpCamera.capture(options).catch(() => ({ result: 'cancel' as const, dataUrl: undefined }));
  if (answer.result !== 'photo' || !answer.dataUrl) return null;
  return dataUrlToBlob(answer.dataUrl);
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const [head, body = ''] = dataUrl.split(',');
  const type = /data:([^;]+)/.exec(head ?? '')?.[1] ?? 'image/jpeg';
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type });
}

/**
 * LP-180: the iPhone photo library straight from a glass button, without the web file input's
 * "Photo Library / Take Photo / Choose Files" menu (and the glass press left behind under it).
 * Null where the app cannot: then the web input is used, from the same tap.
 */
export function canPickNatively(): boolean {
  return nativePlatform() === 'ios' && nativePluginAvailable('LpCamera');
}

/**
 * A file the app wrote (a recorded or picked video), read through Capacitor's file address. For a
 * video the app's file server answers with a plain response, not an HTTP one, so `fetch` sees
 * status 0 and `ok` false even though the whole file arrived: what counts is that bytes came.
 */
export async function readNativeFile(path: string): Promise<Blob> {
  const response = await fetch(Capacitor.convertFileSrc(path));
  const blob = await response.blob();
  if (!blob.size) throw new Error(`The video could not be read (${response.status}).`);
  return blob;
}

export async function pickNativePhotos(limit: number, options: { videos?: boolean } = {}): Promise<File[]> {
  const answer = await LpCamera.pickPhotos({ limit, ...(options.videos ? { videos: true } : {}) }).catch(() => ({ photos: [] as string[], items: undefined }));
  // An app build from before videos answers only `photos`.
  const items = answer.items ?? answer.photos.map((dataUrl) => ({ kind: 'image' as const, dataUrl }));
  const files = await Promise.all(
    items.map(async (item, index): Promise<File | null> => {
      if (item.kind === 'image' && item.dataUrl) return new File([dataUrlToBlob(item.dataUrl)], `photo-${index + 1}.jpg`, { type: 'image/jpeg' });
      if (item.kind === 'video' && item.path) {
        const blob = await readNativeFile(item.path).catch(() => null);
        const type = item.type ?? 'video/quicktime';
        return blob ? new File([blob], `video-${index + 1}.${type === 'video/mp4' ? 'mp4' : 'mov'}`, { type }) : null;
      }
      return null;
    }),
  );
  return files.filter((file): file is File => file !== null);
}
