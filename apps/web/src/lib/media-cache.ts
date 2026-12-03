'use client';

import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { nativePluginAvailable } from './native';

/**
 * LP-137: in the iPhone and Android apps, photos already seen (posts, messages, workout, progress
 * and food photos, avatars) are kept as files in the app's own storage, so a screen opened offline
 * shows them. Owner's decision of 2026-12-03: other people's photos too, inside the app only.
 *
 * Every photo's link is signed per read, so a photo is known by its address without the signature
 * (`mediaKey`). A photo is kept when it has loaded on screen, and drawn from the file when the
 * network cannot load it. At most `MAX_KEPT` per account, the least recently shown going first;
 * all of it goes on sign-out or "Delete offline data" (`forgetMedia`). Videos are never kept.
 *
 * `lp.media.kept:<account>` holds, per photo, a hash of its address, the file and when it was
 * last shown; never the photo, and never the address itself.
 */
export const MAX_KEPT = 500;
const INDEX = 'lp.media.kept:';
const DIR = 'media';

type Index = Record<string, { file: string; at: number }>;

/** Only our own storage's signed photos. */
export function isSignedMedia(src: string): boolean {
  try {
    const url = new URL(src);
    return url.protocol === 'https:' && url.hostname.endsWith('.r2.cloudflarestorage.com') && url.searchParams.has('X-Amz-Signature');
  } catch {
    return false;
  }
}

/** The photo's identity: its address without the signature, which changes on every read. */
export function mediaKey(src: string): string {
  const url = new URL(src);
  return `${url.origin}${url.pathname}`;
}

async function hashOf(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)]
    .slice(0, 16)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

/** Which kept photos go to stay within `max`: the least recently shown. Pure, for the test. */
export function overflow(index: Index, max = MAX_KEPT): string[] {
  const entries = Object.entries(index).sort((a, b) => a[1].at - b[1].at);
  return entries.slice(0, Math.max(0, entries.length - max)).map(([hash]) => hash);
}

function readIndex(userId: string): Index {
  try {
    return (JSON.parse(localStorage.getItem(INDEX + userId) ?? '{}') as Index) ?? {};
  } catch {
    return {};
  }
}

function writeIndex(userId: string, index: Index) {
  try {
    localStorage.setItem(INDEX + userId, JSON.stringify(index));
  } catch {
    /* full: the photos stay, unlisted, until forgotten */
  }
}

let account: string | null = null;
let observer: MutationObserver | null = null;
const saving = new Set<string>();
let queue: Promise<void> = Promise.resolve();

async function keep(userId: string, src: string) {
  const hash = await hashOf(mediaKey(src));
  const index = readIndex(userId);
  if (index[hash]) {
    index[hash].at = Date.now();
    writeIndex(userId, index);
    return;
  }
  if (saving.has(hash)) return;
  saving.add(hash);
  // One at a time: the screen's own loading comes first.
  queue = queue.then(async () => {
    try {
      const response = await CapacitorHttp.get({ url: src, responseType: 'blob' });
      if (response.status !== 200 || typeof response.data !== 'string' || account !== userId) return;
      const { Filesystem, Directory } = await import('@capacitor/filesystem');
      const written = await Filesystem.writeFile({ path: `${DIR}/${userId}/${hash}`, data: response.data, directory: Directory.Data, recursive: true });
      const now = readIndex(userId);
      now[hash] = { file: written.uri, at: Date.now() };
      const gone = overflow(now);
      for (const old of gone) {
        await Filesystem.deleteFile({ path: now[old].file }).catch(() => undefined);
        delete now[old];
      }
      writeIndex(userId, now);
    } catch {
      /* no connection or no room: shown from the network as before */
    } finally {
      saving.delete(hash);
    }
  });
}

/** The kept file for this photo, as an address the web view can draw. */
async function keptSrc(userId: string, src: string): Promise<string | undefined> {
  const index = readIndex(userId);
  const entry = index[await hashOf(mediaKey(src))];
  if (!entry) return undefined;
  entry.at = Date.now();
  writeIndex(userId, index);
  return Capacitor.convertFileSrc(entry.file);
}

const WATCHED = '__lpMedia';

function watch(img: HTMLImageElement) {
  const tagged = img as HTMLImageElement & { [WATCHED]?: boolean };
  if (tagged[WATCHED]) return;
  tagged[WATCHED] = true;
  const userId = account;
  if (!userId) return;
  const tryKept = async () => {
    const src = img.getAttribute('src') ?? '';
    if (!isSignedMedia(src)) return;
    const kept = await keptSrc(userId, src);
    if (kept && img.getAttribute('src') === src) img.src = kept;
  };
  img.addEventListener('load', () => {
    const src = img.getAttribute('src') ?? '';
    if (isSignedMedia(src) && account === userId) void keep(userId, src);
  });
  img.addEventListener('error', () => void tryKept());
  // Offline already: no need to wait for the failure.
  if (!navigator.onLine) void tryKept();
  else if (img.complete && img.naturalWidth > 0 && isSignedMedia(img.src)) void keep(userId, img.src);
}

function scan(root: ParentNode) {
  if (root instanceof HTMLImageElement) watch(root);
  root.querySelectorAll?.('img').forEach((img) => watch(img));
}

/** Starts keeping and serving photos for this account. Returns the stop. Nothing outside the app. */
export function startMediaCache(userId: string): () => void {
  if (!nativePluginAvailable('Filesystem') || typeof MutationObserver === 'undefined') return () => undefined;
  account = userId;
  scan(document);
  observer = new MutationObserver((changes) => {
    for (const change of changes) {
      if (change.type === 'attributes' && change.target instanceof HTMLImageElement) {
        // A new link for the same element: watch it afresh for that photo.
        (change.target as HTMLImageElement & { [WATCHED]?: boolean })[WATCHED] = false;
        watch(change.target);
      }
      change.addedNodes.forEach((node) => node instanceof Element && scan(node));
    }
  });
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
  return () => {
    observer?.disconnect();
    observer = null;
    if (account === userId) account = null;
  };
}

/** Sign-out and "Delete offline data": every kept photo of the account goes. */
export async function forgetMedia(userId: string): Promise<void> {
  try {
    localStorage.removeItem(INDEX + userId);
  } catch {
    /* nothing listed */
  }
  if (!nativePluginAvailable('Filesystem')) return;
  try {
    const { Filesystem, Directory } = await import('@capacitor/filesystem');
    await Filesystem.rmdir({ path: `${DIR}/${userId}`, directory: Directory.Data, recursive: true });
  } catch {
    /* already gone */
  }
}
