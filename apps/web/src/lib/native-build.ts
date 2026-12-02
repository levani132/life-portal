/**
 * LP-130: this code is the copy the native apps carry (`LP_NATIVE_BUILD=1`, see next.config.js),
 * not the website. Baked in at build time, so it is the same on the server and in the browser.
 */
export const NATIVE_BUILD = process.env.NEXT_PUBLIC_NATIVE_BUILD === '1';

/**
 * A page with an id in its address is built once for the native apps, with this as the id; the
 * app's file server answers every id with that template (`apps/mobile`, `NATIVE_ROUTES`), and the
 * page reads the real id from the address (`usePathParam`).
 */
export const TEMPLATE_PARAM = '_';

/**
 * For a dynamic route's `layout.native.tsx` (the native build only: on the website a static-params
 * function would make the page static, which the per-request CSP nonce forbids).
 */
export function templateParams<K extends string>(name: K): Array<Record<K, string>> {
  return [{ [name]: TEMPLATE_PARAM } as Record<K, string>];
}

/** The website's own address, for links people share and pages outside the app. */
export const SITE_URL = (process.env['NEXT_PUBLIC_SITE_URL'] || 'https://lifeportal.one').replace(/\/$/, '');

/**
 * Where a shared link points. In a browser that is this site; inside the native app the page's
 * own origin is the phone (`capacitor://localhost`), so links use the website's address.
 */
export function publicOrigin(): string {
  if (NATIVE_BUILD || typeof window === 'undefined') return SITE_URL;
  return window.location.origin;
}
