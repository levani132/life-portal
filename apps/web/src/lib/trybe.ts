import { consentApplies, marketingAllowed } from './consent';

/**
 * LP-287 (spec 062): Trybe's attribution pixel, which credits the creator whose link brought a
 * visitor (`/join?trybe=<id>`).
 *
 * - Loaded only through `onMarketingConsent()` (spec 061), only on the public pages below, only
 *   signed out, never in the native apps (`TrybePixel` decides; `components/trybe-pixel.tsx`).
 * - The pixel code and store id are public (they are in every visitor's page source); the Orders
 *   API key is not, and lives only on the API (`TRYBE_ORDERS_API_KEY`).
 * - Withdrawing consent deletes Trybe's first-party cookies (`clearTrybe()`).
 * - At sign-up the visitor ID goes with the form (`trybeVidForSignup()`), so the account carries
 *   it and the server can report its Plus payments to Trybe. Never shown to anyone.
 * - LP-331: on `/join`, under the same consent, the link's code and the time of the visit are kept
 *   on this device (`rememberTrybeClick()`; a later click replaces an earlier one) and go with the
 *   sign-up too (`trybeSignupFields()`), so the creator is paid a Manual Bonus for what Trybe's
 *   7-day window does not credit. Withdrawing consent deletes it.
 * - LP-341: without any consent, a sign-up made on a page whose address carries `?trybe=<code>`
 *   sends that code and the time the page was opened (`trybeUrlClick()`), like a referral code
 *   typed in. It is read from the address at the moment of sign-up and kept nowhere on the device:
 *   the emailed-code step stays on the same page, and Google and Apple carry it in the API's own
 *   round-trip state (`trybe`/`trybeAt` on their start address). The pixel and its cookies still
 *   need consent, so such an account has a code but no visitor ID.
 */
export const TRYBE = {
  pixelCode: process.env.NEXT_PUBLIC_TRYBE_PIXEL_CODE || 'px_2c5c33754dd2',
  storeId: process.env.NEXT_PUBLIC_TRYBE_STORE_ID || '65fb0b3f-c2ce-45e8-8cbd-ee5aa0ece927',
  /** Our own tracking address (a CNAME to Trybe's proxy), where `pixel.js` is served from. */
  domain: 'track.lifeportal.one',
  serviceUrl: 'https://prod-trybe-platform-6mi3j.ondigitalocean.app/attribution',
  /**
   * LP-294: our creator program on Trybe ("LifePortal Creators", its invite link, owner 2026-12-08),
   * linked from `/creators`. Public; `NEXT_PUBLIC_TRYBE_PROGRAM_URL` overrides it.
   */
  programUrl: process.env.NEXT_PUBLIC_TRYBE_PROGRAM_URL || 'https://jointrybe.com/auth/program-invite/cmxegj61g00050wlh5g67rmmo',
};

/** The public pages the pixel may load on: the landing page, sign-in, sign-up, pricing and `/join`. */
const PIXEL_PATHS = ['/', '/login', '/register', '/pricing'];

export function trybePixelPath(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, '') || '/';
  return PIXEL_PATHS.includes(path) || path === '/join' || path.startsWith('/join/');
}

interface TrybeWindow {
  _trybe?: Record<string, unknown>;
  trybe?: { getVisitorId?: () => unknown };
}

const SCRIPT_MARK = 'data-lp-trybe';
/** The visitor ID kept in this tab while it leaves for Google or Apple to sign up. */
const HELD = 'lp.trybe.vid';

/** LP-331: the last creator link clicked on this device, kept until sign-up (marketing consent only). */
const CLICK = 'lp.trybe.click';

/** Whether the pixel was loaded on this page (it cannot be unloaded: a reload drops it). */
export function trybeLoaded(): boolean {
  return typeof document !== 'undefined' && !!document.querySelector(`script[${SCRIPT_MARK}]`);
}

/** Trybe's snippet, as it generated it for us, written as code (the CSP allows no inline script). */
export function loadTrybePixel(): void {
  if (!consentApplies() || !marketingAllowed() || trybeLoaded()) return;
  const w = window as unknown as TrybeWindow;
  w._trybe = w._trybe || {
    pixelCode: TRYBE.pixelCode,
    storeId: TRYBE.storeId,
    platform: 'CUSTOM',
    autoTracking: 'false',
    customDomain: TRYBE.domain,
    serviceUrl: TRYBE.serviceUrl,
  };
  const script = document.createElement('script');
  script.src = `https://${TRYBE.domain}/pixel.js`;
  script.async = true;
  script.setAttribute('data-pixel-code', TRYBE.pixelCode);
  script.setAttribute('data-store-id', TRYBE.storeId);
  script.setAttribute('data-platform', 'CUSTOM');
  script.setAttribute('data-auto-tracking', 'false');
  script.setAttribute(SCRIPT_MARK, '');
  document.head.appendChild(script);
}

/** Trybe's cookie names. */
export function trybeCookieNames(storeId = TRYBE.storeId): string[] {
  return ['ugc_vid', `ugc_vid_${storeId}`];
}

/** The domains a first-party cookie on `hostname` may have been set for (the host and its parents). */
export function cookieDomains(hostname: string): string[] {
  const labels = hostname.split('.');
  const out = [''];
  for (let i = 0; i < labels.length - 1; i += 1) out.push(labels.slice(i).join('.'));
  return out;
}

/** Reads a cookie by name from a `document.cookie` string. */
export function readCookie(cookies: string, name: string): string | undefined {
  for (const part of cookies.split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) {
      try {
        return decodeURIComponent(part.slice(at + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

/** Consent withdrawn (or never given): Trybe's cookies and anything held for sign-up go. */
export function clearTrybe(): void {
  if (typeof document === 'undefined') return;
  for (const name of trybeCookieNames()) {
    if (readCookie(document.cookie, name) === undefined) continue;
    for (const domain of cookieDomains(window.location.hostname)) {
      document.cookie = `${name}=; Max-Age=0; path=/${domain ? `; domain=${domain}` : ''}`;
    }
  }
  try {
    window.sessionStorage.removeItem(HELD);
  } catch {
    /* nothing held */
  }
  forgetTrybeClick();
}

/** What a visitor ID may look like (the API checks the same, `TRYBE_VID_PATTERN`). */
const VID = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,99}$/;

function liveVid(): string | undefined {
  try {
    const fromPixel = (window as unknown as TrybeWindow).trybe?.getVisitorId?.();
    if (typeof fromPixel === 'string' && VID.test(fromPixel)) return fromPixel;
  } catch {
    /* the pixel is not ready */
  }
  for (const name of [...trybeCookieNames()].reverse()) {
    const value = readCookie(document.cookie, name);
    if (value && VID.test(value)) return value;
  }
  return undefined;
}

/** Before leaving for Google or Apple: the visitor ID waits in this tab until the account is made. */
export function holdTrybeVid(): void {
  if (!marketingAllowed()) return;
  const vid = liveVid();
  if (!vid) return;
  try {
    window.sessionStorage.setItem(HELD, vid);
  } catch {
    /* not kept: the account is just not attributed */
  }
}

/**
 * The visitor ID to send with a sign-up, only with marketing consent and never in the native
 * apps: the pixel's, its cookie, or the one held while signing up with Google or Apple.
 */
export function trybeVidForSignup(): string | undefined {
  if (typeof window === 'undefined' || !marketingAllowed()) return undefined;
  const live = liveVid();
  if (live) return live;
  try {
    const held = window.sessionStorage.getItem(HELD);
    return held && VID.test(held) ? held : undefined;
  } catch {
    return undefined;
  }
}

/** The account is made: the held copy (and the remembered click) are no longer needed. */
export function forgetHeldTrybeVid(): void {
  try {
    window.sessionStorage.removeItem(HELD);
  } catch {
    /* nothing held */
  }
  forgetTrybeClick();
}

// ---- LP-331: the creator link's code and when it was clicked --------------------------------

/** What a link code may look like (the API checks the same, `TRYBE_CODE_PATTERN`). */
const CODE = /^[A-Za-z0-9][A-Za-z0-9_-]{3,31}$/;

export interface TrybeClickRecord {
  code: string;
  /** ISO 8601. */
  at: string;
  /** LP-355: the click came through the creator's bio link (`/c/<name>` → `/join?…&via=bio`). */
  via?: 'bio';
}

/** LP-355: `via=bio` in an address, the only `via` kept. */
const viaFrom = (params: URLSearchParams): { via?: 'bio' } => (params.get('via') === 'bio' ? { via: 'bio' } : {});

/** The click a `/join` address records: its `trybe` code, if it looks like one. */
export function trybeClickFrom(pathname: string, search: string, at: string): TrybeClickRecord | undefined {
  const path = pathname.replace(/\/+$/, '');
  if (path !== '/join' && !path.startsWith('/join/')) return undefined;
  const params = new URLSearchParams(search);
  const code = params.get('trybe')?.trim();
  return code && CODE.test(code) && Number.isFinite(Date.parse(at)) ? { code, at, ...viaFrom(params) } : undefined;
}

/** Of two clicks, the later one. */
export function laterClick(a: TrybeClickRecord | undefined, b: TrybeClickRecord | undefined): TrybeClickRecord | undefined {
  if (!a) return b;
  if (!b) return a;
  return Date.parse(b.at) > Date.parse(a.at) ? b : a;
}

function storedClick(): TrybeClickRecord | undefined {
  try {
    const value = JSON.parse(window.localStorage.getItem(CLICK) ?? 'null') as Partial<TrybeClickRecord> | null;
    return value && typeof value.code === 'string' && CODE.test(value.code) && typeof value.at === 'string' && Number.isFinite(Date.parse(value.at))
      ? { code: value.code, at: value.at, ...(value.via === 'bio' ? { via: 'bio' as const } : {}) }
      : undefined;
  } catch {
    return undefined;
  }
}

/** When this page was opened: the click, even when the cookie choice came a little later. */
function openedAt(): string {
  const origin = typeof performance !== 'undefined' ? performance.timeOrigin : NaN;
  return new Date(Number.isFinite(origin) && origin > 0 ? origin : Date.now()).toISOString();
}

/**
 * On `/join?trybe=<code>`, with marketing consent: keeps the code and the time of the visit on
 * this device until sign-up. A later click replaces an earlier one (Trybe credits the last).
 */
export function rememberTrybeClick(): void {
  if (typeof window === 'undefined' || !marketingAllowed()) return;
  const click = trybeClickFrom(window.location.pathname, window.location.search, openedAt());
  if (!click) return;
  const kept = laterClick(storedClick(), click);
  try {
    window.localStorage.setItem(CLICK, JSON.stringify(kept));
  } catch {
    /* not kept: the account is just not attributed */
  }
}

export function forgetTrybeClick(): void {
  try {
    window.localStorage.removeItem(CLICK);
  } catch {
    /* nothing kept */
  }
}

/**
 * LP-341: the creator link's click in this page's own address (`?trybe=<code>`, on any page a
 * sign-up form is on), timed when the page was opened. Needs no consent: nothing is stored.
 */
export function trybeUrlClick(): TrybeClickRecord | undefined {
  if (typeof window === 'undefined') return undefined;
  return signedInClickFrom(window.location.search, openedAt());
}

/** LP-341: the same click as `trybe` and `trybeAt` for Google's and Apple's start address. */
export function trybeStartParams(query: URLSearchParams): void {
  const click = trybeUrlClick();
  if (!click) return;
  query.set('trybe', click.code);
  query.set('trybeAt', click.at);
  if (click.via) query.set('trybeVia', click.via);
}

/**
 * What goes with a sign-up. Always: the link click in this page's address (LP-341). With marketing
 * consent also the visitor ID and the click kept on the device; of the two clicks, the later.
 */
export function trybeSignupFields(): { trybeVid?: string; trybeCode?: string; trybeClickedAt?: string; trybeVia?: string } {
  if (typeof window === 'undefined') return {};
  const fromUrl = trybeUrlClick();
  const fields = (click: TrybeClickRecord) => ({ trybeCode: click.code, trybeClickedAt: click.at, ...(click.via ? { trybeVia: click.via } : {}) });
  if (!marketingAllowed()) return fromUrl ? fields(fromUrl) : {};
  const vid = trybeVidForSignup();
  const click = laterClick(storedClick(), fromUrl);
  return { ...(vid ? { trybeVid: vid } : {}), ...(click ? fields(click) : {}) };
}

// ---- LP-333: a creator link opened while signed in ------------------------------------------

/** This tab's record of the clicks already reported (code and time), so a re-render sends nothing. */
const REPORTED = 'lp.trybe.reported';

/** The click any address with `?trybe=<code>` records, on any page. */
export function signedInClickFrom(search: string, at: string): TrybeClickRecord | undefined {
  const params = new URLSearchParams(search);
  const code = params.get('trybe')?.trim();
  return code && CODE.test(code) && Number.isFinite(Date.parse(at)) ? { code, at, ...viaFrom(params) } : undefined;
}

/**
 * Signed in, with marketing consent: the click this page's address records, once per page load,
 * for `POST /creators/click`. The server keeps it on the account (never shown) so a creator's
 * Manual Bonus never pays for a payment Trybe credited after this click. Undefined when there is
 * nothing to send.
 */
export function signedInClickToReport(): TrybeClickRecord | undefined {
  if (typeof window === 'undefined' || !marketingAllowed()) return undefined;
  const click = signedInClickFrom(window.location.search, openedAt());
  if (!click) return undefined;
  const key = `${click.code}@${click.at}`;
  try {
    if (window.sessionStorage.getItem(REPORTED) === key) return undefined;
    window.sessionStorage.setItem(REPORTED, key);
  } catch {
    /* sent anyway: the server merges repeats */
  }
  return click;
}

const PLATFORM_NAMES: Record<string, string> = { tiktok: 'TikTok', instagram: 'Instagram', youtube: 'YouTube' };

/** LP-348: Trybe's raw platform value ("tiktok") as people write it ("TikTok"); anything else capitalised. */
export function platformName(platform?: string): string | undefined {
  if (!platform) return undefined;
  return PLATFORM_NAMES[platform.toLowerCase()] ?? platform.charAt(0).toUpperCase() + platform.slice(1);
}
