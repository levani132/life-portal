import { setConsent } from './consent';
import { clearTrybe, cookieDomains, holdTrybeVid, loadTrybePixel, readCookie, TRYBE, trybeLoaded, trybePixelPath, trybeVidForSignup } from './trybe';

const vid = '3f1c2a9e-7b4d-4c1e-9a2b-5d6e7f8a9b0c';

afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  document.head.querySelectorAll('script').forEach((script) => script.remove());
  for (const name of ['ugc_vid', `ugc_vid_${TRYBE.storeId}`]) document.cookie = `${name}=; Max-Age=0; path=/`;
  document.documentElement.removeAttribute('data-app');
});

describe('Trybe pixel (LP-287)', () => {
  it('belongs to the public pages only', () => {
    for (const path of ['/', '/login', '/register/', '/pricing', '/join', '/join/x']) expect(trybePixelPath(path)).toBe(true);
    for (const path of ['/nutrition', '/settings', '/privacy', '/joined', '/u/ana']) expect(trybePixelPath(path)).toBe(false);
  });

  it('loads only with marketing consent, once, and never in the native apps', () => {
    loadTrybePixel();
    expect(trybeLoaded()).toBe(false);
    setConsent(true);
    document.documentElement.setAttribute('data-app', '');
    loadTrybePixel();
    expect(trybeLoaded()).toBe(false);
    document.documentElement.removeAttribute('data-app');
    loadTrybePixel();
    loadTrybePixel();
    const scripts = document.head.querySelectorAll('script[data-lp-trybe]');
    expect(scripts).toHaveLength(1);
    expect((scripts[0] as HTMLScriptElement).src).toBe('https://track.lifeportal.one/pixel.js');
    expect(scripts[0].getAttribute('data-pixel-code')).toBe(TRYBE.pixelCode);
  });

  it('sends the visitor ID with a sign-up only with consent, and forgets it when consent goes', () => {
    document.cookie = `ugc_vid_${TRYBE.storeId}=${vid}; path=/`;
    expect(trybeVidForSignup()).toBeUndefined();
    setConsent(true);
    expect(trybeVidForSignup()).toBe(vid);
    holdTrybeVid();
    expect(sessionStorage.getItem('lp.trybe.vid')).toBe(vid);
    clearTrybe();
    expect(readCookie(document.cookie, `ugc_vid_${TRYBE.storeId}`)).toBeUndefined();
    expect(sessionStorage.getItem('lp.trybe.vid')).toBeNull();
  });

  it('ignores a cookie that does not look like a visitor ID', () => {
    setConsent(true);
    document.cookie = 'ugc_vid=<b>x</b>; path=/';
    expect(trybeVidForSignup()).toBeUndefined();
  });

  it('knows which domains a cookie may have been set on', () => {
    expect(cookieDomains('lifeportal.one')).toEqual(['', 'lifeportal.one']);
    expect(cookieDomains('www.lifeportal.one')).toEqual(['', 'www.lifeportal.one', 'lifeportal.one']);
    expect(readCookie('a=1; ugc_vid=abc; b=2', 'ugc_vid')).toBe('abc');
  });
});
