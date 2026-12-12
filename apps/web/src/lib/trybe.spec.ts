import { setConsent } from './consent';
import { clearTrybe, cookieDomains, forgetHeldTrybeVid, holdTrybeVid, laterClick, loadTrybePixel, readCookie, rememberTrybeClick, signedInClickFrom, signedInClickToReport, TRYBE, trybeClickFrom, trybeLoaded, trybePixelPath, trybeSignupFields, trybeStartParams, trybeUrlClick, trybeVidForSignup } from './trybe';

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

describe('the creator link click (LP-331)', () => {
  const at = '2026-12-10T09:00:00.000Z';
  afterEach(() => window.history.replaceState(null, '', '/'));

  it('reads the code from a /join address only, and only when it looks like one', () => {
    expect(trybeClickFrom('/join', '?trybe=AbCd1234', at)).toEqual({ code: 'AbCd1234', at });
    expect(trybeClickFrom('/join/', '?utm_source=x&trybe=x9_Y-z00', at)).toEqual({ code: 'x9_Y-z00', at });
    expect(trybeClickFrom('/register', '?trybe=AbCd1234', at)).toBeUndefined();
    for (const bad of ['', '?trybe=', '?trybe=ab', '?trybe=%3Cb%3E', `?trybe=${'a'.repeat(33)}`]) expect(trybeClickFrom('/join', bad, at)).toBeUndefined();
    expect(trybeClickFrom('/join', '?trybe=AbCd1234', 'not a time')).toBeUndefined();
  });

  it('keeps the later of two clicks', () => {
    const early = { code: 'AbCd1234', at: '2026-12-01T00:00:00.000Z' };
    const late = { code: 'ZyXw9876', at };
    expect(laterClick(early, late)).toBe(late);
    expect(laterClick(late, early)).toBe(late);
    expect(laterClick(undefined, early)).toBe(early);
  });

  it('is kept only with marketing consent, goes with the sign-up, and is forgotten after', () => {
    window.history.replaceState(null, '', '/join?trybe=AbCd1234');
    rememberTrybeClick();
    expect(localStorage.getItem('lp.trybe.click')).toBeNull();
    setConsent(true);
    rememberTrybeClick();
    expect(localStorage.getItem('lp.trybe.click')).not.toBeNull();
    window.history.replaceState(null, '', '/join');
    expect(trybeSignupFields()).toMatchObject({ trybeCode: 'AbCd1234' });
    expect(Number.isFinite(Date.parse(trybeSignupFields().trybeClickedAt ?? ''))).toBe(true);
    forgetHeldTrybeVid();
    expect(trybeSignupFields()).toEqual({});
  });

  it('LP-355: keeps via=bio with the click, through storage and into the sign-up and Google’s start', () => {
    const at = '2026-12-12T10:00:00.000Z';
    expect(trybeClickFrom('/join', '?trybe=AbCd1234&via=bio', at)).toEqual({ code: 'AbCd1234', at, via: 'bio' });
    expect(trybeClickFrom('/join', '?trybe=AbCd1234&via=ads', at)).toEqual({ code: 'AbCd1234', at });
    expect(signedInClickFrom('?trybe=AbCd1234&via=bio', at)).toEqual({ code: 'AbCd1234', at, via: 'bio' });
    window.history.replaceState(null, '', '/join?trybe=AbCd1234&via=bio');
    expect(trybeSignupFields()).toMatchObject({ trybeCode: 'AbCd1234', trybeVia: 'bio' });
    const query = new URLSearchParams();
    trybeStartParams(query);
    expect(query.get('trybeVia')).toBe('bio');
    setConsent(true);
    rememberTrybeClick();
    window.history.replaceState(null, '', '/join');
    expect(trybeSignupFields()).toMatchObject({ trybeCode: 'AbCd1234', trybeVia: 'bio' });
    forgetHeldTrybeVid();
  });

  it('LP-341: goes with a sign-up from the address without consent, and is stored nowhere', () => {
    window.history.replaceState(null, '', '/join?trybe=AbCd1234');
    rememberTrybeClick();
    const fields = trybeSignupFields();
    expect(fields).toMatchObject({ trybeCode: 'AbCd1234' });
    expect(fields.trybeVid).toBeUndefined();
    expect(Number.isFinite(Date.parse(fields.trybeClickedAt ?? ''))).toBe(true);
    expect(trybeUrlClick()).toMatchObject({ code: 'AbCd1234' });
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(document.cookie).toBe('');
    // Google's and Apple's start address carries it for the round trip.
    const query = new URLSearchParams();
    trybeStartParams(query);
    expect(query.get('trybe')).toBe('AbCd1234');
    expect(query.get('trybeAt')).toBe(fields.trybeClickedAt);
    // A code that does not look like one is not sent.
    window.history.replaceState(null, '', '/join?trybe=%3Cb%3E');
    expect(trybeSignupFields()).toEqual({});
    window.history.replaceState(null, '', '/join');
    expect(trybeSignupFields()).toEqual({});
  });

  it('replaces an earlier click with a later one, never the other way round', () => {
    setConsent(true);
    localStorage.setItem('lp.trybe.click', JSON.stringify({ code: 'OldCode1', at: '2000-01-01T00:00:00.000Z' }));
    window.history.replaceState(null, '', '/join?trybe=NewCode2');
    rememberTrybeClick();
    expect(trybeSignupFields().trybeCode).toBe('NewCode2');
    localStorage.setItem('lp.trybe.click', JSON.stringify({ code: 'Future01', at: '2999-01-01T00:00:00.000Z' }));
    rememberTrybeClick();
    expect(trybeSignupFields().trybeCode).toBe('Future01');
  });

  it('goes when consent is withdrawn', () => {
    setConsent(true);
    window.history.replaceState(null, '', '/join?trybe=AbCd1234');
    rememberTrybeClick();
    clearTrybe();
    expect(localStorage.getItem('lp.trybe.click')).toBeNull();
  });
});

describe('a creator link opened signed in (LP-333)', () => {
  afterEach(() => window.history.replaceState(null, '', '/'));

  it('reads the code on any page, only when it looks like one', () => {
    const at = '2026-12-10T09:00:00.000Z';
    expect(signedInClickFrom('?trybe=AbCd1234', at)).toEqual({ code: 'AbCd1234', at });
    expect(signedInClickFrom('?trybe=%3Cb%3E', at)).toBeUndefined();
    expect(signedInClickFrom('', at)).toBeUndefined();
  });

  it('is reported only with marketing consent, and once per page load', () => {
    window.history.replaceState(null, '', '/nutrition?trybe=AbCd1234');
    expect(signedInClickToReport()).toBeUndefined();
    setConsent(true);
    expect(signedInClickToReport()).toMatchObject({ code: 'AbCd1234' });
    expect(signedInClickToReport()).toBeUndefined();
  });
});
