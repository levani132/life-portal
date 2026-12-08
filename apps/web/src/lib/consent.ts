import { NATIVE_BUILD } from './native-build';

/**
 * LP-290 (spec 061): the website's cookie consent, kept on this device only.
 *
 * Necessary storage (sign-in, settings, the offline copy) needs no consent and is not governed
 * here. The one optional purpose is marketing: Trybe's attribution pixel (LP-287), which credits the
 * creator whose link brought a visitor. Nothing marketing may load before `onMarketingConsent()`
 * calls back, and nothing here ever applies inside the iPhone or Android app, which never ask and
 * never load it.
 */

/** The device's record of the choice (first-party `localStorage`, never sent to the server). */
export const CONSENT_KEY = 'lp.consent';
/** Bump when the purposes change: every stored choice is then asked again. */
export const CONSENT_VERSION = 1;
/** A choice is asked again after a year, as EU regulators expect. */
export const CONSENT_DAYS = 365;
/** Fired on `window` when the choice changes (detail: the new `Consent`). */
export const CONSENT_EVENT = 'lp:consent';
/** Fired on `window` by a "Cookie settings" link: the banner opens to change the choice. */
export const CONSENT_OPEN_EVENT = 'lp:consent-open';

export interface Consent {
  /** `CONSENT_VERSION` at the time of the choice. */
  v: number;
  /** Whether the optional marketing cookie may be set. */
  marketing: boolean;
  /** The day the choice was made, `YYYY-MM-DD` (UTC). */
  at: string;
}

/**
 * The public website pages the banner may show on (signed out only). The coming creator/join
 * pages (LP-287) go here too; `/join` is reserved for them.
 */
const CONSENT_PATHS = [
  '/',
  '/login',
  '/register',
  '/pricing',
  '/for-trainers',
  '/support',
  '/terms',
  '/privacy',
  '/rules',
  '/refunds',
  '/delete-account',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
];

export function consentPath(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, '') || '/';
  return CONSENT_PATHS.includes(path) || path === '/join' || path.startsWith('/join/');
}

function day(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/** A stored value read back, or `null` when there is none, it is unreadable, old or expired. */
export function parseConsent(raw: string | null, now: Date = new Date()): Consent | null {
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object') return null;
  const { v, marketing, at } = value as Record<string, unknown>;
  if (v !== CONSENT_VERSION || typeof marketing !== 'boolean' || typeof at !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(at)) return null;
  const made = Date.parse(`${at}T00:00:00Z`);
  if (Number.isNaN(made)) return null;
  const age = (Date.parse(`${day(now)}T00:00:00Z`) - made) / 86_400_000;
  if (age < 0 || age >= CONSENT_DAYS) return null;
  return { v, marketing, at };
}

/** Whether consent is a question here at all: the website, never the native apps. */
export function consentApplies(): boolean {
  if (NATIVE_BUILD || typeof document === 'undefined') return false;
  const html = document.documentElement;
  return !html.hasAttribute('data-app') && !html.hasAttribute('data-native');
}

/** This device's current choice, or `null` while none (or none still valid) was made. */
export function getConsent(now: Date = new Date()): Consent | null {
  try {
    return parseConsent(window.localStorage.getItem(CONSENT_KEY), now);
  } catch {
    return null;
  }
}

/** Records the choice on this device and tells every listener (this tab now, others by `storage`). */
export function setConsent(marketing: boolean, now: Date = new Date()): Consent {
  const consent: Consent = { v: CONSENT_VERSION, marketing, at: day(now) };
  try {
    window.localStorage.setItem(CONSENT_KEY, JSON.stringify(consent));
  } catch {
    // No storage (private mode): the choice holds for this page only, and is asked again next time.
  }
  window.dispatchEvent(new CustomEvent<Consent>(CONSENT_EVENT, { detail: consent }));
  return consent;
}

/** Whether the marketing cookie may be set now. Always false in the native apps. */
export function marketingAllowed(now: Date = new Date()): boolean {
  return consentApplies() && getConsent(now)?.marketing === true;
}

/** Calls back with the new choice whenever it changes, in this tab or another. Returns the unsubscribe. */
export function onConsentChange(callback: (consent: Consent | null) => void): () => void {
  const changed = (event: Event) => callback((event as CustomEvent<Consent>).detail ?? getConsent());
  const stored = (event: StorageEvent) => {
    if (event.key === CONSENT_KEY || event.key === null) callback(getConsent());
  };
  window.addEventListener(CONSENT_EVENT, changed);
  window.addEventListener('storage', stored);
  return () => {
    window.removeEventListener(CONSENT_EVENT, changed);
    window.removeEventListener('storage', stored);
  };
}

/**
 * Runs `callback` once marketing consent is given: at once if it already is, or the moment it
 * becomes so. Never on the native apps. Returns a function that cancels the wait.
 *
 * LP-287 loads Trybe's pixel (track.lifeportal.one) from here and nowhere else. Withdrawing
 * consent later does not call back: the loader must also listen with `onConsentChange()` and,
 * when `marketing` turns false, stop and delete the cookie it set.
 */
export function onMarketingConsent(callback: () => void): () => void {
  if (!consentApplies()) return () => undefined;
  if (marketingAllowed()) {
    callback();
    return () => undefined;
  }
  const stop = onConsentChange((consent) => {
    if (consent?.marketing && consentApplies()) {
      stop();
      callback();
    }
  });
  return stop;
}

/** Opens the banner to change the choice (the "Cookie settings" links). */
export function openConsentSettings(): void {
  window.dispatchEvent(new Event(CONSENT_OPEN_EVENT));
}

/** Calls back when a "Cookie settings" link asks for the banner. Returns the unsubscribe. */
export function onConsentOpen(callback: () => void): () => void {
  window.addEventListener(CONSENT_OPEN_EVENT, callback);
  return () => window.removeEventListener(CONSENT_OPEN_EVENT, callback);
}
