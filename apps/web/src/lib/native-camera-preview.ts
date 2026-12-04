'use client';

import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { nativePluginAvailable } from './native';
import { dataUrlToBlob } from './native-camera';

/**
 * LP-182: the phone's camera behind the page (`LpCameraPreviewPlugin.swift` / `.kt`). The page
 * keeps drawing its own camera screen and leaves a transparent window: `<html>` gets
 * `native-camera-on` (see global.css), everything is hidden except the element marked
 * `data-native-camera`, and that element's background is clear where the picture shows. Rects are
 * CSS pixels relative to the viewport.
 */
interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface LpCameraPreviewPlugin {
  start(options: Rect & { facing: 'back' | 'front'; barcodes?: boolean }): Promise<void>;
  setRect(options: Rect): Promise<void>;
  setVisible(options: { visible: boolean }): Promise<void>;
  takePhoto(): Promise<{ dataUrl: string }>;
  focus(options: { x: number; y: number }): Promise<void>;
  stop(): Promise<void>;
  addListener(event: 'barcode', listener: (data: { code: string }) => void): Promise<PluginListenerHandle>;
  addListener(event: 'shutter', listener: () => void): Promise<PluginListenerHandle>;
}

const LpCameraPreview = registerPlugin<LpCameraPreviewPlugin>('LpCameraPreview');

export const nativePreviewAvailable = () => nativePluginAvailable('LpCameraPreview');

export function rectOf(element: Element | null): Rect {
  const box = element?.getBoundingClientRect();
  return box ? { x: box.left, y: box.top, width: box.width, height: box.height } : { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight };
}

/** Makes the page see-through around the camera, or not. */
export function seeThrough(on: boolean) {
  document.documentElement.classList.toggle('native-camera-on', on);
}

export const nativePreview = {
  start: (rect: Rect, options: { facing?: 'back' | 'front'; barcodes?: boolean } = {}) =>
    LpCameraPreview.start({ ...rect, facing: options.facing ?? 'back', ...(options.barcodes ? { barcodes: true } : {}) }),
  setRect: (rect: Rect) => LpCameraPreview.setRect(rect).catch(() => undefined),
  setVisible: (visible: boolean) => LpCameraPreview.setVisible({ visible }).catch(() => undefined),
  focus: (x: number, y: number) => LpCameraPreview.focus({ x, y }).catch(() => undefined),
  stop: () => LpCameraPreview.stop().catch(() => undefined),
  /** A full-quality photo from the phone's camera, as a JPEG. */
  takePhoto: async (): Promise<Blob> => dataUrlToBlob((await LpCameraPreview.takePhoto()).dataUrl),
  onBarcode: (listener: (code: string) => void) => LpCameraPreview.addListener('barcode', ({ code }) => listener(code)),
  onShutter: (listener: () => void) => LpCameraPreview.addListener('shutter', listener),
};
