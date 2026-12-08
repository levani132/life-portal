import { Global, Module } from '@nestjs/common';
import { KNOWN_ABUSE_MATCH, type KnownImageMatch } from '@life-portal/shared-domain';
import { CONFIG, type AppConfig } from '../config/configuration';
import { KNOWN_SDK_SHA384, loadEdgeHasher, PhotoDnaMatcher } from './photodna';

/** What a check says about a set of images: the categories it flagged, by the service's names. */
export interface ImageVerdict {
  flagged: string[];
  /** The service's score per category, 0 to 1: the highest across the images. Kept for tuning. */
  scores?: Record<string, number>;
  /**
   * LP-262: photos that matched known child sexual abuse material (PhotoDNA). When present,
   * `flagged` holds `known-abuse-match` and nothing else was asked: such a post is handled by
   * docs/runbooks/csam-reporting.md, never shown, never kept.
   */
  known?: KnownImageMatch[];
}

/**
 * Checks images another person will see (spec 039). It is given short-lived read links, never
 * the files and never who they belong to. Throws `ImageCheckError` when the service refuses or
 * cannot be reached; the caller keeps the post hidden and tries again later.
 */
export interface ImageChecker {
  /** Which checks run: OpenAI's classification, PhotoDNA's known-image matching, or both. */
  readonly provider: 'openai' | 'photodna' | 'photodna+openai';
  /** Whether photos are matched against known abuse material (LP-262). */
  readonly knownImages: boolean;
  check(urls: string[]): Promise<ImageVerdict>;
}

export const IMAGE_CHECKER = 'IMAGE_CHECKER';

export { ImageCheckError } from './image-check-error';
import { ImageCheckError } from './image-check-error';

interface ModerationAnswer {
  results?: { categories?: Record<string, boolean>; category_scores?: Record<string, number> }[];
}

/**
 * OpenAI's moderation endpoint (`omni-moderation-latest`), which takes image links and is free
 * of charge. One request per image, because it accepts a single image per call. Errors carry the
 * status only, never a link or the key. It does not recognise known abuse images: see
 * docs/modules/moderation.md for what that leaves open.
 */
export class OpenAiImageChecker implements ImageChecker {
  readonly provider = 'openai' as const;
  readonly knownImages = false;

  constructor(
    private readonly apiKey: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async check(urls: string[]): Promise<ImageVerdict> {
    const flagged = new Set<string>();
    const scores: Record<string, number> = {};
    for (const url of urls) {
      let response: Response;
      try {
        response = await this.fetchImpl('https://api.openai.com/v1/moderations', {
          method: 'POST',
          headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: 'omni-moderation-latest', input: [{ type: 'image_url', image_url: { url } }] }),
          signal: AbortSignal.timeout(20_000),
        });
      } catch {
        throw new ImageCheckError('The image check could not be reached.');
      }
      if (!response.ok) throw new ImageCheckError(`The image check refused the request (HTTP ${response.status}).`);
      const answer = (await response.json().catch(() => null)) as ModerationAnswer | null;
      const categories = answer?.results?.[0]?.categories;
      if (!categories || typeof categories !== 'object') throw new ImageCheckError('The image check gave an answer that could not be read.');
      for (const [name, on] of Object.entries(categories)) if (on === true) flagged.add(name);
      for (const [name, score] of Object.entries(answer?.results?.[0]?.category_scores ?? {})) {
        if (typeof score === 'number' && Number.isFinite(score)) scores[name] = Math.max(scores[name] ?? 0, Math.round(score * 1000) / 1000);
      }
    }
    return { flagged: [...flagged].sort(), scores };
  }
}

/**
 * LP-262: PhotoDNA first, then (if configured) OpenAI's classification. A match ends the check:
 * the post goes to the CSAM procedure, and the photos are sent nowhere else. Either failing throws,
 * so the post stays held.
 */
export class CombinedImageChecker implements ImageChecker {
  readonly provider: ImageChecker['provider'];
  readonly knownImages = true;

  constructor(
    private readonly matcher: Pick<PhotoDnaMatcher, 'match'>,
    private readonly classifier: ImageChecker | null,
  ) {
    this.provider = classifier ? 'photodna+openai' : 'photodna';
  }

  async check(urls: string[]): Promise<ImageVerdict> {
    const known = await this.matcher.match(urls);
    if (known.length) return { flagged: [KNOWN_ABUSE_MATCH], known };
    return this.classifier ? this.classifier.check(urls) : { flagged: [] };
  }
}

/** PhotoDNA alone, when its key and a working SDK are in place; loaded once for the server. */
export async function photoDnaMatcherFor(config: AppConfig): Promise<PhotoDnaMatcher | null> {
  if (!config.photoDna) return null;
  const hasher = await loadEdgeHasher(config.photoDna.sdk, [...KNOWN_SDK_SHA384, ...(config.photoDna.sdkSha384 ? [config.photoDna.sdkSha384] : [])]);
  return hasher ? new PhotoDnaMatcher(config.photoDna.key, hasher) : null;
}

/** Builds `IMAGE_CHECKER` from the config: PhotoDNA and/or OpenAI, or `null` when neither is set. */
export async function imageCheckerFor(config: AppConfig, matcher?: PhotoDnaMatcher | null): Promise<ImageChecker | null> {
  const classifier = config.imageCheck?.provider === 'openai' ? new OpenAiImageChecker(config.imageCheck.apiKey) : null;
  const known = matcher === undefined ? await photoDnaMatcherFor(config) : matcher;
  return known ? new CombinedImageChecker(known, classifier) : classifier;
}

/** PhotoDNA alone, for the PHOTODNA_MATCHER token. */
export const PHOTODNA_MATCHER = 'PHOTODNA_MATCHER';
/**
 * LP-268: what checks chat photos: PhotoDNA alone (never OpenAI's classifier: a private chat's
 * legal photos are nobody's to judge), and only with `PHOTODNA_CHATS=on`. `null` otherwise.
 */
export const CHAT_IMAGE_MATCHER = 'CHAT_IMAGE_MATCHER';

/** Provides `IMAGE_CHECKER` (posts, profile photos, wallpapers) and `CHAT_IMAGE_MATCHER`. */
@Global()
@Module({
  providers: [
    { provide: PHOTODNA_MATCHER, inject: [CONFIG], useFactory: (config: AppConfig) => photoDnaMatcherFor(config) },
    {
      provide: IMAGE_CHECKER,
      inject: [CONFIG, PHOTODNA_MATCHER],
      useFactory: (config: AppConfig, matcher: PhotoDnaMatcher | null): Promise<ImageChecker | null> => imageCheckerFor(config, matcher),
    },
    {
      provide: CHAT_IMAGE_MATCHER,
      inject: [CONFIG, PHOTODNA_MATCHER],
      useFactory: (config: AppConfig, matcher: PhotoDnaMatcher | null) => (config.photoDnaChats ? matcher : null),
    },
  ],
  exports: [IMAGE_CHECKER, CHAT_IMAGE_MATCHER],
})
export class ImageCheckModule {}
