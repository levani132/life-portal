'use client';

import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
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
  start(options: Rect & { facing: 'back' | 'front'; barcodes?: boolean; video?: boolean; mirrorFront?: boolean }): Promise<void>;
  flip(options: { facing: 'back' | 'front' }): Promise<void>;
  startRecording(): Promise<void>;
  stopRecording(): Promise<{ path: string; durationMs: number; type: string }>;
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

/**
 * Start and stop run one after another: the food camera's stop and the post camera's start (Food
 * → Post) are a moment apart, and a stop finishing after the next start would remove its picture.
 */
let queue: Promise<unknown> = Promise.resolve();
function inTurn<T>(step: () => Promise<T>): Promise<T> {
  const next = queue.then(step, step);
  queue = next.catch(() => undefined);
  return next;
}

export const nativePreview = {
  start: (rect: Rect, options: { facing?: 'back' | 'front'; barcodes?: boolean; video?: boolean; mirrorFront?: boolean } = {}) =>
    inTurn(() => LpCameraPreview.start({
      ...rect,
      facing: options.facing ?? 'back',
      ...(options.barcodes ? { barcodes: true } : {}),
      ...(options.video ? { video: true } : {}),
      ...(options.mirrorFront ? { mirrorFront: true } : {}),
    })),
  flip: (facing: 'back' | 'front') => LpCameraPreview.flip({ facing }).catch(() => undefined),
  /** LP-183: recording from the phone's camera; the file is read back through Capacitor's file address. */
  startRecording: () => LpCameraPreview.startRecording(),
  stopRecording: async (): Promise<{ blob: Blob; durationMs: number }> => {
    const { path, durationMs, type } = await LpCameraPreview.stopRecording();
    const response = await fetch(Capacitor.convertFileSrc(path));
    if (!response.ok) throw new Error('The video could not be read.');
    const blob = await response.blob();
    return { blob: blob.type ? blob : new Blob([blob], { type }), durationMs };
  },
  setRect: (rect: Rect) => LpCameraPreview.setRect(rect).catch(() => undefined),
  setVisible: (visible: boolean) => LpCameraPreview.setVisible({ visible }).catch(() => undefined),
  focus: (x: number, y: number) => LpCameraPreview.focus({ x, y }).catch(() => undefined),
  stop: () => inTurn(() => LpCameraPreview.stop().catch(() => undefined)),
  /** A full-quality photo from the phone's camera, as a JPEG. */
  takePhoto: async (): Promise<Blob> => dataUrlToBlob((await LpCameraPreview.takePhoto()).dataUrl),
  onBarcode: (listener: (code: string) => void) => LpCameraPreview.addListener('barcode', ({ code }) => listener(code)),
  onShutter: (listener: () => void) => LpCameraPreview.addListener('shutter', listener),
};

/**
 * Whether a page dialog (other than the camera screen itself) is open over the camera: then the
 * page must be solid again, or the dialog would be hidden with everything else.
 */
export function dialogOverCamera(): boolean {
  return Array.from(document.querySelectorAll('[aria-modal="true"]')).some((dialog) => !dialog.querySelector('[data-native-camera]') && !dialog.closest('[data-native-camera]'));
}
