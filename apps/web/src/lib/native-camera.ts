'use client';

import { registerPlugin } from '@capacitor/core';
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
  pickPhotos(options: { limit: number }): Promise<{ photos: string[] }>;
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

export async function pickNativePhotos(limit: number): Promise<File[]> {
  const { photos } = await LpCamera.pickPhotos({ limit }).catch(() => ({ photos: [] as string[] }));
  return photos.map((dataUrl, index) => new File([dataUrlToBlob(dataUrl)], `photo-${index + 1}.jpg`, { type: 'image/jpeg' }));
}
