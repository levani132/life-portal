import { Logger } from '@nestjs/common';
import { TRYBE_BRAND_API, TRYBE_SUBMISSION_PAGES, TrybeBrandClient, trybeErrorReason, trybeFigures, trybeRanges, trybeSubmission, trybeSubmissionInfo, trybeThumbnailUrl, transcriptFirstLine, trybeMediaLink } from './trybe-brand';
import { TRYBE_MEDIA_PREFIX } from '@life-portal/shared-types';

const KEY = 'tk_live_secret_value_for_test';
const CREATOR = 'creator_0f8fad5b-d9cb-469f-a165-70867728950e';

function client(respond: (url: string, init?: RequestInit) => Promise<Response> | Response, key: string | null = KEY) {
  const trybe = new TrybeBrandClient({ trybeBrandApiKey: key ?? undefined } as never);
  const calls: { url: string; init?: RequestInit }[] = [];
  trybe.fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    return respond(String(input), init);
  }) as typeof fetch;
  let now = 1_000_000;
  trybe.now = () => now;
  return { trybe, calls, advance: (ms: number) => (now += ms) };
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const row = {
  object: 'creator_performance',
  creator: { id: CREATOR, name: 'Ana', avatar_url: 'https://cdn.example/ana.jpg', joined_at: '2026-10-01T12:00:00Z' },
  activity: { last_submission_at: '2026-12-05T09:00:00Z', last_ad_day: '2026-12-06' },
  performance: { start_date: '2026-11-08', end_date: '2026-12-07', currency: 'USD', earnings_cents: 1500, trybe_conversions: 3, trybe_gmv_cents: 3597, new_submissions: 2, active_submissions: 4, ads: 5, spend_cents: 99999, purchases: 40, purchase_value_cents: 500000, roas: 5 },
};

describe('Trybe Brand API client (LP-279)', () => {
  let warn: jest.SpyInstance;
  beforeEach(() => {
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => warn.mockRestore());

  it('maps Trybe’s errors', () => {
    expect([401, 403, 404, 429, 503, 500, undefined].map(trybeErrorReason)).toEqual(['invalid_key', 'not_enabled', 'not_found', 'rate_limited', 'error', 'error', 'error']);
  });

  it('asks nothing without a key', async () => {
    const { trybe, calls } = client(() => json(200, {}), null);
    expect(await trybe.get('/creators')).toEqual({ ok: false, reason: 'key_missing' });
    expect(calls).toHaveLength(0);
  });

  it('sends the key only in the header and never logs it, on success or failure', async () => {
    const { trybe, calls } = client(() => json(429, { error: { type: 'rate_limit_exceeded' } }));
    expect(await trybe.get('/creators', { limit: '100' })).toEqual({ ok: false, reason: 'rate_limited' });
    expect(calls[0].url).toBe(`${TRYBE_BRAND_API}/creators?limit=100`);
    expect((calls[0].init?.headers as Record<string, string>)['authorization']).toBe(`Bearer ${KEY}`);
    expect(calls[0].url).not.toContain(KEY);
    expect(warn).toHaveBeenCalled();
    for (const args of warn.mock.calls) expect(JSON.stringify(args)).not.toContain(KEY);
    const broken = client(() => Promise.reject(new Error(`boom ${KEY}`)));
    expect(await broken.trybe.get('/creators')).toEqual({ ok: false, reason: 'error' });
    for (const args of warn.mock.calls) expect(JSON.stringify(args)).not.toContain(KEY);
  });

  it('keeps an answer five minutes and a refusal one', async () => {
    const ok = client(() => json(200, { object: 'list', data: [], has_more: false }));
    await ok.trybe.get('/creators');
    ok.advance(4 * 60_000);
    await ok.trybe.get('/creators');
    expect(ok.calls).toHaveLength(1);
    ok.advance(2 * 60_000);
    await ok.trybe.get('/creators');
    expect(ok.calls).toHaveLength(2);
    const limited = client(() => json(429, {}));
    await limited.trybe.get('/creators');
    limited.advance(61_000);
    await limited.trybe.get('/creators');
    expect(limited.calls).toHaveLength(2);
  });

  it('reads every page of creators', async () => {
    const { trybe, calls } = client((url) =>
      url.includes('after=c1')
        ? json(200, { data: [{ id: 'creator_b', name: 'Ben', avatar_url: null, joined_at: '2026-01-01T00:00:00Z' }], has_more: false, next_cursor: null })
        : json(200, { data: [{ id: 'creator_z', name: 'Zoe', avatar_url: 'https://cdn.example/z.jpg' }], has_more: true, next_cursor: 'c1' }),
    );
    expect(await trybe.creators()).toEqual({ ok: true, body: [{ id: 'creator_b', name: 'Ben', joinedAt: '2026-01-01T00:00:00Z' }, { id: 'creator_z', name: 'Zoe', avatarUrl: 'https://cdn.example/z.jpg' }] });
    expect(calls).toHaveLength(2);
  });

  it('keeps a partial list of creators, but not when the whole list is needed (LP-351)', async () => {
    const page1 = json(200, { data: [{ id: 'creator_z', name: 'Zoe' }], has_more: true, next_cursor: 'c1' });
    const failing = client((url) => (url.includes('after=c1') ? json(500, {}) : page1));
    expect(await failing.trybe.creators()).toEqual({ ok: true, body: [{ id: 'creator_z', name: 'Zoe' }] });
    expect(await failing.trybe.creators({ complete: true })).toEqual({ ok: false, reason: 'error' });
    let n = 0;
    const endless = client(() => json(200, { data: [{ id: `creator_${n}`, name: `C${n++}` }], has_more: true, next_cursor: `c${n}` }));
    const capped = await endless.trybe.creators({ complete: true });
    expect(capped).toEqual({ ok: false, reason: 'error' });
    expect(endless.calls).toHaveLength(5);
  });

  it('reads one creator’s figures, Trybe’s own only, and says when Trybe does not list them', async () => {
    const { trybe, calls } = client((url) => (url.includes(CREATOR) ? json(200, { data: [row], has_more: false }) : json(200, { data: [], has_more: false })));
    const answer = await trybe.performance(CREATOR, '2026-11-08', '2026-12-07');
    expect(answer).toEqual({
      ok: true,
      body: {
        creator: { id: CREATOR, name: 'Ana', avatarUrl: 'https://cdn.example/ana.jpg', joinedAt: '2026-10-01T12:00:00Z' },
        figures: { startDate: '2026-11-08', endDate: '2026-12-07', earningsCents: 1500, trybeConversions: 3, trybeGmvCents: 3597, newSubmissions: 2, lastSubmissionAt: '2026-12-05T09:00:00Z' },
      },
    });
    expect(calls[0].url).toContain('start_date=2026-11-08');
    expect(await trybe.performance('creator_other', '2026-11-08', '2026-12-07')).toEqual({ ok: false, reason: 'not_found' });
  });

  it('never adds ad-platform numbers to the figures', () => {
    const figures = trybeFigures(row)!;
    expect(Object.keys(figures).sort()).toEqual(['earningsCents', 'endDate', 'lastSubmissionAt', 'newSubmissions', 'startDate', 'trybeConversions', 'trybeGmvCents']);
    expect(figures.trybeGmvCents).toBe(3597);
  });

  it('asks for whole days ending yesterday: 30 of them, and since joining at most 365', () => {
    expect(trybeRanges('2026-12-08')).toEqual({ last30: { start: '2026-11-08', end: '2026-12-07' } });
    expect(trybeRanges('2026-12-08', '2026-10-01T12:00:00Z').sinceJoined).toEqual({ start: '2026-10-01', end: '2026-12-07' });
    expect(trybeRanges('2026-12-08', '2024-01-01T00:00:00Z').sinceJoined).toEqual({ start: '2025-12-08', end: '2026-12-07' });
    expect(trybeRanges('2026-12-08', '2026-12-08T09:00:00Z').sinceJoined).toBeUndefined();
  });

  describe('List submissions (LP-331)', () => {
    const submission = (code: string, id: string, name: string) => ({ object: 'submission', id: `sub_${code}`, trybe_id: code, status: 'approved', creator: { id, name } });

    it('reads a submission as its code and creator, and skips anything without both', () => {
      expect(trybeSubmission(submission('AbCd1234', 'creator_a', 'Ana'))).toEqual({ code: 'AbCd1234', creator: { id: 'creator_a', name: 'Ana' } });
      expect(trybeSubmission({ trybe_id: 'AbCd1234' })).toBeUndefined();
      expect(trybeSubmission({ creator: { id: 'creator_a' } })).toBeUndefined();
      expect(trybeSubmission(null)).toBeUndefined();
    });

    it('maps every code on every page to its creator', async () => {
      const { trybe, calls } = client((url) =>
        url.includes('after=p2')
          ? json(200, { data: [submission('Third003', 'creator_a', 'Ana')], has_more: false, next_cursor: null })
          : json(200, {
              data: [
                submission('First001', 'creator_a', 'Ana'),
                submission('Other002', 'creator_b', 'Ben'),
                { trybe_id: 'NoCreator' },
                // LP-345: no code: listed as waiting for one, never as a code.
                { object: 'submission', id: 'cmxj7q18000040wi0jlu4d9rm', status: 'pending', creator: { id: 'creator_b', name: 'Ben' }, title: 'Leg day' },
              ],
              has_more: true,
              next_cursor: 'p2',
            }),
      );
      const ana = { id: 'creator_a', name: 'Ana' };
      const ben = { id: 'creator_b', name: 'Ben' };
      expect(await trybe.codeCreators()).toEqual({
        ok: true,
        body: { codes: { First001: ana, Other002: ben, Third003: ana }, partial: false },
      });
      const listed = await trybe.submissions();
      expect(!listed.ok || listed.body.uncoded).toEqual([{ id: 'cmxj7q18000040wi0jlu4d9rm', creator: ben, title: 'Leg day' }]);
      expect(calls.map((call) => call.url)).toEqual([`${TRYBE_BRAND_API}/submissions?limit=100`, `${TRYBE_BRAND_API}/submissions?limit=100&after=p2`]);
      expect((calls[0].init?.headers as Record<string, string>)['authorization']).toBe(`Bearer ${KEY}`);
    });

    it('fails as a whole only when the first page fails; a later failure leaves the map partial', async () => {
      expect(await client(() => json(401, {})).trybe.codeCreators()).toEqual({ ok: false, reason: 'invalid_key' });
      expect(await client(() => json(200, {}), null).trybe.codeCreators()).toEqual({ ok: false, reason: 'key_missing' });
      const { trybe } = client((url) => (url.includes('after=') ? json(503, {}) : json(200, { data: [submission('First001', 'creator_a', 'Ana')], has_more: true, next_cursor: 'p2' })));
      expect(await trybe.codeCreators()).toEqual({
        ok: true,
        body: { codes: { First001: { id: 'creator_a', name: 'Ana' } }, partial: true },
      });
    });

    it('stops after the last page it may read, and says so', async () => {
      let page = 0;
      const { trybe, calls } = client(() => json(200, { data: [submission(`Code${String(page++).padStart(4, '0')}`, 'creator_a', 'Ana')], has_more: true, next_cursor: `c${page}` }));
      const answer = await trybe.codeCreators();
      expect(calls).toHaveLength(TRYBE_SUBMISSION_PAGES);
      expect(answer.ok && (answer as { body: { partial: boolean } }).body.partial).toBe(true);
    });

    it('asks Trybe again only after five minutes', async () => {
      const { trybe, calls, advance } = client(() => json(200, { data: [], has_more: false }));
      await trybe.codeCreators();
      advance(60_000);
      await trybe.codeCreators();
      expect(calls).toHaveLength(1);
    });
  });

  describe('a submission as shown (LP-332)', () => {
    const base = { id: 'sub_1', trybe_id: 'AnaVid01', creator: { id: 'creator_a', name: 'Ana' } };

    it('reads a video link and views only when they are there, under the names we know', () => {
      expect(trybeSubmissionInfo(base)).toEqual({ id: 'sub_1', code: 'AnaVid01', creator: { id: 'creator_a', name: 'Ana' } });
      expect(trybeSubmissionInfo({ ...base, post_url: 'https://www.tiktok.com/@ana/video/1', views: 1520.4, platform: 'tiktok', status: 'approved', submitted_at: '2026-11-01T10:00:00Z' })).toMatchObject({
        videoUrl: 'https://www.tiktok.com/@ana/video/1',
        views: 1520,
        platform: 'tiktok',
        status: 'approved',
        submittedAt: '2026-11-01T10:00:00Z',
      });
      expect(trybeSubmissionInfo({ ...base, video: { url: 'https://cdn.example/v.mp4' }, metrics: { views: 7 } })).toMatchObject({ videoUrl: 'https://cdn.example/v.mp4', views: 7 });
    });

    it('drops a link that is not https, a negative count and a date it cannot read', () => {
      const info = trybeSubmissionInfo({ ...base, post_url: 'javascript:alert(1)', views: -3, submitted_at: 'soon' });
      expect(info).toEqual({ id: 'sub_1', code: 'AnaVid01', creator: { id: 'creator_a', name: 'Ana' } });
      expect(trybeSubmissionInfo({ ...base, url: 'http://insecure.example/x' })?.videoUrl).toBeUndefined();
      expect(trybeSubmissionInfo({ trybe_id: 'AnaVid01' })).toBeUndefined();
    });

    it('reads Get a submission, bare or under data, and refuses an id that is not one', async () => {
      const { trybe, calls } = client(() => json(200, { data: { ...base, views: 12 } }));
      expect(await trybe.submission('sub_1')).toMatchObject({ ok: true, body: { views: 12 } });
      expect(calls[0].url).toBe(`${TRYBE_BRAND_API}/submissions/sub_1`);
      expect(await trybe.submission('../creators')).toEqual({ ok: false, reason: 'not_found' });
      expect(calls).toHaveLength(1);
    });
  });
});

describe('LP-352: thumbnail and first line', () => {
  const THUMB = 'https://cdn.jointrybe.com/brands/b/submissions/s/thumbnail_s.jpg';
  it('keeps a thumbnail only when it is https on Trybe’s CDN', () => {
    expect(trybeThumbnailUrl(THUMB)).toBe(THUMB);
    for (const bad of ['http://cdn.jointrybe.com/x.jpg', 'https://cdn.jointrybe.com.evil.example/x.jpg', 'https://evil.example/cdn.jointrybe.com/x.jpg', 'https://user:pw@cdn.jointrybe.com/x.jpg', 'https://cdn.jointrybe.com:8443/x.jpg', 'javascript:alert(1)', 42, undefined])
      expect(trybeThumbnailUrl(bad)).toBeUndefined();
  });
  it('reads the first sentence of a transcript as Trybe sends it, as a string, or as segments', () => {
    expect(transcriptFirstLine({ transcript: { language: 'en', text: 'So, this is just a test submission. I hope it’s fine.' } })).toBe('So, this is just a test submission.');
    expect(transcriptFirstLine({ transcript: 'Hey!  Watch\nthis' })).toBe('Hey!');
    expect(transcriptFirstLine({ transcript: [{ text: 'I log every meal' }, { text: 'with a photo. Then' }] })).toBe('I log every meal with a photo.');
    expect(transcriptFirstLine({ transcript: { segments: [{ start: 0, text: 'No full stop here' }] } })).toBe('No full stop here');
    expect(transcriptFirstLine({ segments: [{ text: '<b>Plain</b> text.' }] })).toBe('<b>Plain</b> text.');
  });
  it('cuts a long line at a word, and answers nothing without a transcript', () => {
    const long = transcriptFirstLine({ transcript: { text: `${'word '.repeat(60)}end.` } });
    expect(long?.length).toBeLessThanOrEqual(120);
    expect(long?.endsWith('word…')).toBe(true);
    expect(transcriptFirstLine({ transcript: null })).toBeUndefined();
    expect(transcriptFirstLine({ transcript: { language: 'en' } })).toBeUndefined();
    expect(transcriptFirstLine({})).toBeUndefined();
  });
  it('reads them on a submission, and never the media link', () => {
    const info = trybeSubmissionInfo({
      id: 'submission_1',
      trybe_id: '1e7a7b09',
      creator: { id: 'creator_a', name: 'Ana' },
      thumbnail_url: THUMB,
      transcript: { language: 'en', text: 'First line. Second.' },
      asset: { url: 'https://storage.example/video.mov?X-Amz-Signature=abc', expires_at: '2026-12-12T04:30:30Z' },
      created_at: '2026-12-11T16:37:46.478Z',
    });
    expect(info).toMatchObject({ code: '1e7a7b09', thumbnailUrl: THUMB, firstLine: 'First line.', submittedAt: '2026-12-11T16:37:46.478Z' });
    expect(JSON.stringify(info)).not.toContain('storage.example');
  });
});

describe('LP-354: the media link', () => {
  const good = `${TRYBE_MEDIA_PREFIX}submissions/s/1797007066598_b3.mov?X-Amz-Expires=1200&X-Amz-Signature=abc`;
  it('passes on a link under Trybe’s storage folder for our brand, with its expiry', () => {
    expect(trybeMediaLink({ asset: { url: good, expires_at: '2026-12-12T04:30:30.333Z' } })).toEqual({ url: good, expiresAt: '2026-12-12T04:30:30.333Z' });
    expect(trybeMediaLink({ media_url: good })).toEqual({ url: good });
  });
  it('refuses any other host, folder, scheme, port, credentials or a path climbing out', () => {
    const host = new URL(TRYBE_MEDIA_PREFIX).host;
    for (const bad of [
      good.replace('https:', 'http:'),
      good.replace(host, 'evil.r2.cloudflarestorage.com'),
      good.replace(host, `${host}.evil.example`),
      good.replace(host, `${host}:8443`),
      good.replace('https://', 'https://user:pw@'),
      `https://${host}/other-bucket/x.mov`,
      `https://${host}/ugc-haus-beta/brands/00000000-0000-0000-0000-000000000000/x.mov`,
      `${TRYBE_MEDIA_PREFIX}%2e%2e/%2e%2e/other/x.mov`,
      'javascript:alert(1)',
    ])
      expect(trybeMediaLink({ asset: { url: bad } })).toBeUndefined();
    expect(trybeMediaLink({})).toBeUndefined();
    expect(trybeMediaLink(null)).toBeUndefined();
  });
  it('asks Trybe every time and keeps nothing, while the detail keeps only what it reads', async () => {
    const { trybe, calls } = client(() => json(200, { id: 'submission_1', trybe_id: '1e7a7b09', creator: { id: 'creator_a', name: 'Ana' }, transcript: { text: 'Hi there.' }, asset: { url: good } }));
    expect(await trybe.submissionMedia('submission_1')).toEqual({ ok: true, body: { url: good } });
    expect(await trybe.submissionMedia('submission_1')).toEqual({ ok: true, body: { url: good } });
    expect(calls).toHaveLength(2);
    const info = await trybe.submission('submission_1');
    expect(info).toMatchObject({ ok: true, body: { firstLine: 'Hi there.' } });
    expect(JSON.stringify(info)).not.toContain('X-Amz');
    await trybe.submission('submission_1');
    expect(calls).toHaveLength(3);
    expect(JSON.stringify([...(trybe as unknown as { cache: Map<string, unknown> }).cache.values()])).not.toContain('X-Amz');
  });
});

