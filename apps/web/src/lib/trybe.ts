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

/** The account is made: the held copy is no longer needed. */
export function forgetHeldTrybeVid(): void {
  try {
    window.sessionStorage.removeItem(HELD);
  } catch {
    /* nothing held */
  }
}
