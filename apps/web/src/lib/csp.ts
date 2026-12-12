/**
 * Issue #33: the web app's Content-Security-Policy. Pure, so the proxy and the tests build the
 * same policy.
 *
 * - **Scripts: a per-request nonce with `'strict-dynamic'`.** Next.js puts each page's data in
 *   inline scripts that differ per page and per build, so no fixed list of hashes can allow them
 *   (the experimental SRI option was tried in a production build and left them uncovered). A
 *   nonce means every page renders on request; see `docs/DECISIONS.md`.
 * - **`'unsafe-eval'` only in development**, where React needs it; never in production.
 *   `'wasm-unsafe-eval'` always (spec 051): the barcode reader is WebAssembly; it permits no JS eval.
 * - **Network:** this origin, the API's origin when it is another site (before #29's switch),
 *   and the storage origin for photo uploads and signed reads.
 * - **Styles allow inline**: React `style={{…}}` attributes and Next's style tags need it, and
 *   styles cannot run code.
 */
import { TRYBE_MEDIA_PREFIX } from '@life-portal/shared-types';

export interface CspInput {
  nonce: string;
  dev: boolean;
  /** `NEXT_PUBLIC_API_URL`: relative (this origin) or absolute (another site). */
  apiUrl: string | undefined;
  /** `NEXT_PUBLIC_STORAGE_ORIGIN`, already validated by `originOnly`. */
  storageOrigin: string | undefined;
  /**
   * `NEXT_PUBLIC_API_PUBLIC_URL`: the API's own address. The live socket goes there directly
   * (Vercel's `/api` cannot carry a websocket), so its `wss:` origin is allowed.
   */
  liveUrl?: string | undefined;
}

/**
 * `value` as a bare origin (`https://host[:port]`), or undefined when it is anything else: a path,
 * a query, credentials, another scheme. A malformed value must not widen the policy.
 */
export function originOnly(value: string | undefined): string | undefined {
  const raw = value?.trim();
  if (!raw) return undefined;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return undefined;
  }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return undefined;
  if (url.username || url.password || url.search || url.hash) return undefined;
  if (url.pathname !== '/' && url.pathname !== '') return undefined;
  // One exact host: no wildcard, nothing a policy would read as another source.
  if (!/^[a-z0-9.-]+$/.test(url.hostname)) return undefined;
  if (raw.replace(/\/$/, '') !== url.origin) return undefined;
  return url.origin;
}

/** The API's origin when it is not this one. */
function apiOrigin(apiUrl: string | undefined): string | undefined {
  if (!apiUrl || apiUrl.startsWith('/')) return undefined;
  try {
    return new URL(apiUrl).origin;
  } catch {
    return undefined;
  }
}

/**
 * Paddle (the merchant of record for Plus): its script is loaded by ours, which
 * `'strict-dynamic'` already trusts; its checkout frames, images and calls need these.
 */
const PADDLE = 'https://*.paddle.com';
const PADDLE_CHECKOUT = 'https://buy.paddle.com https://sandbox-buy.paddle.com';

/**
 * LP-287: Trybe's attribution pixel (loaded only with marketing consent, on public pages). Its
 * script comes from our own tracking address and is inserted by ours (trusted under
 * `'strict-dynamic'`; the host is listed for browsers without it); it reports there and to Trybe's
 * attribution service.
 */
const TRYBE_SCRIPT = 'https://track.lifeportal.one';
/** LP-279: Trybe creators' profile photos in the Creators admin (Trybe's API documents this CDN). */
const TRYBE_IMAGES = 'https://cdn.jointrybe.com';
/**
 * LP-354: a creator's own video, played from Trybe's short-lived signed link: only Trybe's storage
 * host, and only its bucket's folder for our brand (a path, so nothing else on that host plays).
 */
const TRYBE_MEDIA = TRYBE_MEDIA_PREFIX;
const TRYBE_CONNECT = 'https://track.lifeportal.one https://prod-trybe-platform-6mi3j.ondigitalocean.app';

export function buildCsp({ nonce, dev, apiUrl, storageOrigin, liveUrl }: CspInput): string {
  const extra = (...values: (string | undefined)[]) => values.filter(Boolean).join(' ');
  const api = apiOrigin(apiUrl);
  const live = apiOrigin(liveUrl ?? apiUrl)?.replace(/^http/, 'ws');
  const directives: [string, string][] = [
    ['default-src', "'self'"],
    // Spec 051: `'wasm-unsafe-eval'` lets the barcode reader's WebAssembly compile. It allows
    // WebAssembly only; JavaScript `eval` stays refused in production.
    ['script-src', extra("'self'", `'nonce-${nonce}'`, "'strict-dynamic'", "'wasm-unsafe-eval'", dev ? "'unsafe-eval'" : undefined, TRYBE_SCRIPT)],
    ['style-src', "'self' 'unsafe-inline'"],
    ['img-src', extra("'self'", 'data:', 'blob:', storageOrigin, PADDLE, TRYBE_SCRIPT, TRYBE_IMAGES)],
    ['media-src', extra("'self'", 'blob:', storageOrigin, TRYBE_MEDIA)],
    ['font-src', "'self' data:"],
    // Development: the dev server's hot reload socket.
    ['connect-src', extra("'self'", api, live, storageOrigin, PADDLE, TRYBE_CONNECT, dev ? 'ws:' : undefined)],
    // Paddle's checkout opens in its own frame (owner, 2026-12-01: Paddle sells Plus).
    ['frame-src', extra("'self'", PADDLE_CHECKOUT)],
    ['worker-src', "'self'"],
    ['manifest-src', "'self'"],
    ['object-src', "'none'"],
    ['base-uri', "'self'"],
    ['frame-ancestors', "'none'"],
    ['form-action', "'self'"],
  ];
  return directives.map(([name, value]) => `${name} ${value}`).join('; ');
}

/** Report-only until `CSP_ENFORCE=true` (issue #33: verify on real devices first). */
export const cspHeaderName = (enforce: boolean) =>
  enforce ? 'Content-Security-Policy' : 'Content-Security-Policy-Report-Only';
