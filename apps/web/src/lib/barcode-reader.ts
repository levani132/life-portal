import { registerPlugin } from '@capacitor/core';
import { nativePluginAvailable } from './native';

/**
 * Spec 051: reads a retail barcode (EAN-13, EAN-8, UPC-A, UPC-E) from a video frame.
 *
 * Where the browser has `BarcodeDetector` with those formats (Chrome on Android), that is used.
 * iPhone Safari has none, so the zxing-wasm reader is loaded on first use, with its WebAssembly
 * served from this site (`/zxing/`, copied from the pinned package version) rather than a CDN.
 * Nothing leaves the device: the frame is read here and only the code is used.
 */
export const ZXING_VERSION = '3.1.6';
const WASM_PATH = `/zxing/zxing_reader-${ZXING_VERSION}.wasm`;

/** The frame is cropped to the middle band and scaled to this width: fast, and enough for a barcode. */
const FRAME_WIDTH = 720;

type Reader = (frame: ImageData | HTMLCanvasElement) => Promise<string | null>;

interface NativeDetector {
  detect(source: HTMLCanvasElement): Promise<{ rawValue: string; format: string }[]>;
}
type NativeDetectorClass = {
  new (options: { formats: string[] }): NativeDetector;
  getSupportedFormats(): Promise<string[]>;
};

const NATIVE_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];

let reader: Promise<Reader> | null = null;

/**
 * A retail code: 8, 12 or 13 digits, and for 12 and 13 a valid check digit (the reader checks it
 * too; a second look costs nothing). An 8-digit code may be UPC-E, whose check digit belongs to
 * its expanded form, so the reader's own check is trusted there.
 */
export function validRetailCode(text: string): boolean {
  if (/^\d{8}$/.test(text)) return true;
  if (!/^\d{12,13}$/.test(text)) return false;
  const digits = text.split('').map(Number);
  const check = digits.pop() as number;
  const sum = digits.reverse().reduce((total, digit, index) => total + digit * (index % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

async function nativeReader(): Promise<Reader | null> {
  const Detector = (globalThis as { BarcodeDetector?: NativeDetectorClass }).BarcodeDetector;
  if (!Detector) return null;
  const supported = await Detector.getSupportedFormats().catch(() => [] as string[]);
  const formats = NATIVE_FORMATS.filter((format) => supported.includes(format));
  if (!formats.includes('ean_13')) return null;
  const detector = new Detector({ formats });
  return async (frame) => {
    if (!(frame instanceof HTMLCanvasElement)) return null;
    const found = await detector.detect(frame).catch(() => []);
    return found.map((code) => code.rawValue).find(validRetailCode) ?? null;
  };
}

async function wasmReader(): Promise<Reader> {
  const zxing = await import('zxing-wasm/reader');
  zxing.prepareZXingModule({
    overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? WASM_PATH : prefix + path) },
  });
  return async (frame) => {
    const data = frame instanceof HTMLCanvasElement ? frame.getContext('2d')?.getImageData(0, 0, frame.width, frame.height) : frame;
    if (!data) return null;
    const results = await zxing.readBarcodes(data, { formats: ['EAN13', 'EAN8', 'UPCA', 'UPCE'], tryHarder: true, maxNumberOfSymbols: 1 });
    return results.filter((result) => result.isValid).map((result) => result.text).find(validRetailCode) ?? null;
  };
}

/**
 * LP-150: in the app, the phone's own scanner (Vision on iPhone, ML Kit on Android) reads the
 * frame: faster, and better in low light than the WebAssembly reader. The frame goes to it as a
 * JPEG over the bridge and never leaves the phone. Older app builds without the plugin keep zxing.
 */
function appReader(): Reader | null {
  if (!nativePluginAvailable('LpBarcode')) return null;
  const plugin = registerPlugin<{ read(options: { image: string }): Promise<{ codes: string[] }> }>('LpBarcode');
  return async (frame) => {
    if (!(frame instanceof HTMLCanvasElement)) return null;
    const image = frame.toDataURL('image/jpeg', 0.85);
    const { codes } = await plugin.read({ image }).catch(() => ({ codes: [] as string[] }));
    return codes.find(validRetailCode) ?? null;
  };
}

/** The reader, loaded once. */
export function barcodeReader(): Promise<Reader> {
  const app = appReader();
  reader ??= app ? Promise.resolve(app) : nativeReader().then((native) => native ?? wasmReader());
  reader.catch(() => {
    reader = null;
  });
  return reader;
}

/** The middle band of the video, where the person aims the packet, drawn into `canvas`. */
export function frameFrom(video: HTMLVideoElement, canvas: HTMLCanvasElement): HTMLCanvasElement | null {
  const width = video.videoWidth;
  const height = video.videoHeight;
  if (!width || !height) return null;
  // A band across the middle: 90% of the width, half the height (barcodes are wide and short).
  const sw = Math.round(width * 0.9);
  const sh = Math.round(Math.min(height * 0.5, sw * 0.75));
  const sx = Math.round((width - sw) / 2);
  const sy = Math.round((height - sh) / 2);
  const scale = Math.min(1, FRAME_WIDTH / sw);
  canvas.width = Math.round(sw * scale);
  canvas.height = Math.round(sh * scale);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  return canvas;
}
