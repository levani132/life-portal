import { join } from 'node:path';
import { Logger } from '@nestjs/common';
import { photoDnaBatches, readMatchHashAnswer, type KnownImageMatch } from '@life-portal/shared-domain';
import { ImageCheckError } from './image-check-error';

/**
 * LP-262: turns a photo into a PhotoDNA Edge Hash ("PreHashV2", base64), with Microsoft's SDK.
 * The hash cannot be turned back into the picture; only it leaves the server.
 */
export interface EdgeHasher {
  hash(image: Uint8Array): Promise<string>;
}

const MATCH_HASH_URL = 'https://api.microsoftmoderator.com/photodna/v1.0/MatchHash';
/** Larger photos are not ours: post photos are re-encoded on the device to well under this. */
const MAX_IMAGE_BYTES = 25 * 1024 * 1024;

/**
 * LP-262: matches photos with known child sexual abuse material through Microsoft PhotoDNA Cloud
 * Service. Each photo is read once from its short-lived link, hashed here, and only the hash is
 * sent, five to a request. Nothing about the person goes with it. Throws `ImageCheckError` when a
 * photo cannot be read or hashed or PhotoDNA does not answer for every hash, so the caller keeps
 * the post held (a photo that was not checked is never taken as clean). Errors name no link,
 * hash or key.
 */
export class PhotoDnaMatcher {
  constructor(
    private readonly key: string,
    private readonly hasher: EdgeHasher,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async match(urls: string[]): Promise<KnownImageMatch[]> {
    const hashes: string[] = [];
    for (const url of urls) hashes.push(await this.hasher.hash(await this.read(url)).catch((error: unknown) => {
      throw error instanceof ImageCheckError ? error : new ImageCheckError('A photo could not be hashed for PhotoDNA.');
    }));
    const matches: KnownImageMatch[] = [];
    for (const batch of photoDnaBatches(hashes)) {
      let response: Response;
      try {
        response = await this.fetchImpl(MATCH_HASH_URL, {
          method: 'POST',
          headers: { 'Ocp-Apim-Subscription-Key': this.key, 'Content-Type': 'application/json' },
          body: JSON.stringify(batch.items.map((value) => ({ DataRepresentation: 'PreHashV2', Value: value }))),
          signal: AbortSignal.timeout(20_000),
        });
      } catch {
        throw new ImageCheckError('PhotoDNA could not be reached.');
      }
      if (!response.ok) throw new ImageCheckError(`PhotoDNA refused the request (HTTP ${response.status}).`);
      const answer: unknown = await response.json().catch(() => null);
      try {
        matches.push(...readMatchHashAnswer(answer, batch.items.length, batch.offset));
      } catch (error) {
        throw new ImageCheckError((error as Error).message);
      }
    }
    return matches;
  }

  private async read(url: string): Promise<Uint8Array> {
    let response: Response;
    try {
      response = await this.fetchImpl(url, { signal: AbortSignal.timeout(30_000) });
    } catch {
      throw new ImageCheckError('A photo could not be read for PhotoDNA.');
    }
    if (!response.ok) throw new ImageCheckError(`A photo could not be read for PhotoDNA (HTTP ${response.status}).`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (!bytes.length || bytes.length > MAX_IMAGE_BYTES) throw new ImageCheckError('A photo is empty or too large for PhotoDNA.');
    return bytes;
  }
}

const log = new Logger('PhotoDNA');

/** The Edge Hash SDK's single-file WebAssembly build, which `PHOTODNA_SDK` points at (a folder). */
const SDK_SCRIPT = 'photoDnaEdgeHashS.js';
/**
 * SHA-384 (base64) of the SDK script as Microsoft publishes it beside each release
 * (`photoDnaEdgeHashS.js-sha384.txt`): 1.05.009. It runs inside the server, so any other file is
 * refused. A newer release sets its own with `PHOTODNA_SDK_SHA384`.
 */
export const KNOWN_SDK_SHA384 = ['u+D3bKgLBvuEEzE8k1Z3ueB0nvVuYOsNn1whXBrHjG4EbFqCEl0y4Qwd34dTIT21'];

/** How long the WebAssembly module may take to start. */
const SDK_READY_MS = 15_000;

/** What the SDK's script defines once its WebAssembly module has started (Microsoft's Node sample). */
interface EdgeHashGlobals {
  pdnaHash?: unknown;
  PhotoDnaEdgeHashV2FromImageData?: (
    pixels: Uint8Array,
    width: number,
    height: number,
    format: 'RGB' | 'RGBA',
  ) => { count: number; data: { PhotoDna?: string }[] } | Promise<{ count: number; data: { PhotoDna?: string }[] }>;
}

/** Where the script may be under `location`: the folder itself, or the SDK's own layout. */
export function sdkScriptCandidates(location: string): string[] {
  return [join(location, SDK_SCRIPT), join(location, 'webassembly', SDK_SCRIPT), join(location, 'clientlibrary', 'webassembly', SDK_SCRIPT)];
}

/**
 * Loads Microsoft's Edge Hash SDK (WebAssembly) the way Microsoft's Node sample does: its script
 * runs in this process with a stub `document`, and is ready when `pdnaHash` exists. The script is
 * licensed and is never in this public repository (nor read by an assistant): it is placed where
 * `PHOTODNA_SDK` says (Render's Secret Files, `/etc/secrets`). Answers null, and the server boots
 * without known-image matching, when it is missing or does not start; the log says why. Each
 * photo is decoded to RGB(A) pixels with sharp, and the last hash returned is the one sent (the
 * one with any border removed, when there is one).
 */
export async function loadEdgeHasher(location: string, checksums: readonly string[] = KNOWN_SDK_SHA384): Promise<EdgeHasher | null> {
  const fs = await import('node:fs');
  const vm = await import('node:vm');
  const { createHash } = await import('node:crypto');
  const script = sdkScriptCandidates(location).find((candidate) => fs.existsSync(candidate));
  if (!script) {
    log.warn(`PHOTODNA_SDK is set, but ${SDK_SCRIPT} is not there: known-image matching is off.`);
    return null;
  }
  const source = fs.readFileSync(script);
  const digest = createHash('sha384').update(source).digest('base64');
  if (!checksums.includes(digest)) {
    log.error(`${SDK_SCRIPT} is not a release Microsoft published (its SHA-384 is not known): known-image matching is off.`);
    return null;
  }
  // The process's own global, where the script's `var`s land (under a test runner `globalThis` is
  // a sandbox, so it is asked for by name).
  const scope = vm.runInThisContext('globalThis') as EdgeHashGlobals & { document?: unknown };
  // The script finds itself through `document.currentScript`; the stub is removed once it has
  // started, because on a server other libraries take a `document` to mean a browser.
  const stubbed = scope.document === undefined;
  try {
    if (stubbed) scope.document = { currentScript: { src: script } };
    vm.runInThisContext(source.toString('utf8'), { filename: SDK_SCRIPT });
    const started = Date.now();
    while (typeof scope.pdnaHash !== 'function' || typeof scope.PhotoDnaEdgeHashV2FromImageData !== 'function') {
      if (Date.now() - started > SDK_READY_MS) throw new Error('the WebAssembly module did not start');
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  } catch (error) {
    log.error(`The Edge Hash SDK could not be loaded (${(error as Error).message}): known-image matching is off.`);
    return null;
  } finally {
    if (stubbed) delete scope.document;
  }
  const generate = scope.PhotoDnaEdgeHashV2FromImageData as NonNullable<EdgeHashGlobals['PhotoDnaEdgeHashV2FromImageData']>;
  const sharp = (await import('sharp')).default;
  const hasher: EdgeHasher = {
    async hash(image: Uint8Array): Promise<string> {
      // Rotated as the photo says, colours as sRGB, alpha kept when there is one.
      const { data, info } = await sharp(image, { failOn: 'none' }).rotate().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
      if (info.channels !== 3 && info.channels !== 4) throw new ImageCheckError('A photo had an unexpected pixel layout for PhotoDNA.');
      const result = await generate(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), info.width, info.height, info.channels === 4 ? 'RGBA' : 'RGB');
      const hash = result && result.count > 0 ? result.data[result.count - 1]?.PhotoDna : undefined;
      if (!hash) throw new ImageCheckError('PhotoDNA made no hash for a photo.');
      return hash;
    },
  };
  // A hash of a small made-up picture before turning it on: a library that loads but cannot hash
  // would otherwise hold every photo.
  try {
    const sample = await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 120, g: 160, b: 200 } } }).png().toBuffer();
    await hasher.hash(new Uint8Array(sample));
  } catch (error) {
    log.error(`The Edge Hash SDK loaded but could not hash a test picture (${(error as Error).message}): known-image matching is off.`);
    return null;
  }
  log.log('Known-image matching is on (PhotoDNA Edge Hash SDK loaded and tested).');
  return hasher;
}
