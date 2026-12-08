import { photoDnaConfig } from '../config/configuration';
import { CombinedImageChecker, ImageCheckError, imageCheckerFor } from './image-checker';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { loadEdgeHasher, PhotoDnaMatcher, type EdgeHasher } from './photodna';

const ok = { Status: { Code: 3000, Description: 'OK' }, IsMatch: false, MatchDetails: { MatchFlags: [] } };
const hit = { Status: { Code: 3000, Description: 'OK' }, IsMatch: true, MatchDetails: { MatchFlags: [{ Source: 'Test', Violations: ['A1'], MatchDistance: 182, AdvancedInfo: [{ Key: 'MatchId', Value: '7469692' }] }] }, TrackingId: 't' };

function fakeFetch(answers: unknown[]) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const impl = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (url.startsWith('https://files/')) return new Response(new Uint8Array([1, 2, 3]));
    return new Response(JSON.stringify(answers.shift()), { status: 200 });
  }) as unknown as typeof fetch;
  return { impl, calls };
}
const hasher: EdgeHasher = { hash: async () => 'HASH' };

describe('PhotoDnaMatcher (LP-262)', () => {
  it('sends only hashes, five to a request, with the key, and places each match', async () => {
    const urls = Array.from({ length: 7 }, (_, i) => `https://files/${i}.jpg?sig=secret`);
    const { impl, calls } = fakeFetch([{ MatchResults: [ok, ok, ok, ok, ok] }, { MatchResults: [ok, hit] }]);
    const matches = await new PhotoDnaMatcher('KEY', hasher, impl).match(urls);
    expect(matches).toEqual([{ index: 6, source: 'Test', violations: ['A1'], matchId: '7469692', distance: 182, trackingId: 't' }]);
    const posts = calls.filter((call) => call.init?.method === 'POST');
    expect(posts.map((call) => call.url)).toEqual(Array(2).fill('https://api.microsoftmoderator.com/photodna/v1.0/MatchHash'));
    expect((posts[0].init?.headers as Record<string, string>)['Ocp-Apim-Subscription-Key']).toBe('KEY');
    const body = JSON.parse(String(posts[0].init?.body));
    expect(body).toHaveLength(5);
    expect(body[0]).toEqual({ DataRepresentation: 'PreHashV2', Value: 'HASH' });
    // The photo itself, and its link, never go to Microsoft.
    expect(posts.map((call) => String(call.init?.body)).join()).not.toMatch(/files|sig=/);
  });

  it('fails (and so keeps the post held) when anything is not checked', async () => {
    await expect(new PhotoDnaMatcher('K', hasher, fakeFetch([{ MatchResults: [{ Status: { Code: 3208 } }] }]).impl).match(['https://files/a.jpg'])).rejects.toBeInstanceOf(ImageCheckError);
    const refused = (async (url: string) => (url.startsWith('https://files/') ? new Response(new Uint8Array([1])) : new Response('no', { status: 401 }))) as unknown as typeof fetch;
    await expect(new PhotoDnaMatcher('K', hasher, refused).match(['https://files/a.jpg'])).rejects.toThrow(/HTTP 401/);
    const broken: EdgeHasher = { hash: async () => { throw new Error('wasm'); } };
    await expect(new PhotoDnaMatcher('K', broken, fakeFetch([]).impl).match(['https://files/a.jpg'])).rejects.toThrow(/could not be hashed/);
  });
});

describe('CombinedImageChecker (LP-262)', () => {
  it('a match ends the check: the photos go nowhere else', async () => {
    const classifier = { provider: 'openai' as const, knownImages: false, check: jest.fn(async () => ({ flagged: ['sexual'] })) };
    const known = [{ index: 0, source: 'NCMEC', violations: ['A1'] }];
    const matched = await new CombinedImageChecker({ match: async () => known }, classifier).check(['u']);
    expect(matched).toEqual({ flagged: ['known-abuse-match'], known });
    expect(classifier.check).not.toHaveBeenCalled();
    expect(await new CombinedImageChecker({ match: async () => [] }, classifier).check(['u'])).toEqual({ flagged: ['sexual'] });
    expect(await new CombinedImageChecker({ match: async () => [] }, null).check(['u'])).toEqual({ flagged: [] });
  });

  it('is on only with both the key and the SDK (a missing SDK leaves the classifier alone)', async () => {
    expect(photoDnaConfig({ PHOTODNA_KEY: 'k' })).toBeUndefined();
    expect(photoDnaConfig({ PHOTODNA_SDK: '/sdk' })).toBeUndefined();
    expect(photoDnaConfig({ PHOTODNA_KEY: ' k ', PHOTODNA_SDK: '/sdk' })).toEqual({ key: 'k', sdk: '/sdk' });
    const checker = await imageCheckerFor({ imageCheck: { provider: 'openai', apiKey: 'o' }, photoDna: { key: 'k', sdk: '/sdk' } } as never);
    expect(checker?.provider).toBe('openai');
    expect(checker?.knownImages).toBe(false);
    expect(await imageCheckerFor({} as never)).toBeNull();
  });
});

/**
 * The Edge Hash SDK is licensed and never in this repository (nor read by an assistant): these
 * tests load a stand-in written here that defines the same two functions Microsoft's Node sample
 * relies on (`pdnaHash` when ready, `PhotoDnaEdgeHashV2FromImageData(pixels, w, h, 'RGB'|'RGBA')`).
 */
const sha = (body: string) => require('node:crypto').createHash('sha384').update(body).digest('base64') as string;
function fakeSdk(body: string, layout: 'flat' | 'sdk' = 'flat'): string {
  const dir = mkdtempSync(join(tmpdir(), 'pdna-'));
  const folder = layout === 'sdk' ? join(dir, 'webassembly') : dir;
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'photoDnaEdgeHashS.js'), body);
  sums.push(sha(body));
  return dir;
}

/** The stand-ins' own checksums, as `PHOTODNA_SDK_SHA384` would name them. */
const sums: string[] = [];

describe('loadEdgeHasher (LP-262)', () => {
  it('is off when the SDK is not where PHOTODNA_SDK says', async () => {
    expect(await loadEdgeHasher(mkdtempSync(join(tmpdir(), 'pdna-empty-')))).toBeNull();
  });

  it('loads the SDK as Microsoft’s sample does, hashes decoded pixels, and takes the last hash', async () => {
    const dir = fakeSdk(`
      var pdnaHash = function () {};
      var seenDocument = typeof document;
      var PhotoDnaEdgeHashV2FromImageData = function (pixels, width, height, format) {
        return { count: 2, data: [{ PhotoDna: 'first' }, { PhotoDna: ['last', width, height, format, pixels.length, seenDocument].join(':') }] };
      };
    `, 'sdk');
    const hasher = await loadEdgeHasher(dir, sums);
    expect(hasher).not.toBeNull();
    // The stub document is gone once the module has started.
    expect(typeof (require('node:vm').runInThisContext('globalThis') as { document?: unknown }).document).toBe('undefined');
    const png = await sharp({ create: { width: 3, height: 2, channels: 3, background: { r: 1, g: 2, b: 3 } } }).png().toBuffer();
    expect(await hasher!.hash(new Uint8Array(png))).toBe('last:3:2:RGB:18:object');
    const rgba = await sharp({ create: { width: 2, height: 2, channels: 4, background: { r: 1, g: 2, b: 3, alpha: 0.5 } } }).png().toBuffer();
    expect(await hasher!.hash(new Uint8Array(rgba))).toBe('last:2:2:RGBA:16:object');
  });

  it('stays off when the SDK loads but cannot hash (never a check that holds every photo)', async () => {
    const dir = fakeSdk(`
      var pdnaHash = function () {};
      var PhotoDnaEdgeHashV2FromImageData = function () { return { count: 0, data: [] }; };
    `);
    expect(await loadEdgeHasher(dir, sums)).toBeNull();
  });

  it('refuses a script that is not a published release', async () => {
    const dir = fakeSdk(`var pdnaHash = function () {}; var PhotoDnaEdgeHashV2FromImageData = function () { return { count: 1, data: [{ PhotoDna: 'h' }] }; };`);
    expect(await loadEdgeHasher(dir, ['not-its-checksum'])).toBeNull();
    expect(await loadEdgeHasher(dir, sums)).not.toBeNull();
  });

  it('turns matching on beside the classifier once the SDK works', async () => {
    const dir = fakeSdk(`
      var pdnaHash = function () {};
      var PhotoDnaEdgeHashV2FromImageData = function () { return { count: 1, data: [{ PhotoDna: 'h' }] }; };
    `);
    const checker = await imageCheckerFor({ imageCheck: { provider: 'openai', apiKey: 'o' }, photoDna: { key: 'k', sdk: dir, sdkSha384: sums[sums.length - 1] } } as never);
    expect(checker?.provider).toBe('photodna+openai');
    expect(checker?.knownImages).toBe(true);
  });
});
