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

/**
 * Loads Microsoft's Edge Hash SDK from where `PHOTODNA_SDK` says. Not written yet: it waits for
 * the SDK's files (licensed; never committed to this public repository). Until then it answers
 * null, the server boots without PhotoDNA, and the log says why.
 */
export async function loadEdgeHasher(location: string): Promise<EdgeHasher | null> {
  void location;
  log.warn('PHOTODNA_KEY and PHOTODNA_SDK are set, but the Edge Hash SDK adapter is not in this build yet: known-image matching is off.');
  return null;
}
