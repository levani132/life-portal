import { createHash, randomBytes } from 'node:crypto';
import { cleanTrybeClick, latestClick, type TrybeClick } from '../../billing/trybe-rules';

/** A random URL-safe secret: 32 bytes unless said otherwise. */
export const secret = (bytes = 32) => randomBytes(bytes).toString('base64url');

export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

/** PKCE S256 challenge for a verifier (RFC 7636). */
export const codeChallenge = (verifier: string) => createHash('sha256').update(verifier).digest('base64url');

/**
 * Where the web app goes after Google: a path on the web app itself, nothing else. Anything that
 * could leave the site (`//host`, `/\host`, a scheme, control characters) becomes `/`.
 */
export function safeReturnTo(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 200) return '/';
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return '/';
  // No control characters (a header split, a hidden newline) and no backslash anywhere.
  for (const char of value) {
    const code = char.charCodeAt(0);
    if (code < 0x20 || code === 0x7f || char === '\\') return '/';
  }
  return value;
}

/** A browser's binding hash is a SHA-256 hex digest; nothing else is accepted. */
export const isBindingHash = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

/**
 * LP-341: the creator link's click a round trip carries, from `?trybe=` and `trybeAt` on `start`
 * (the page's own address, read by the browser without any storage). Checked like a sign-up's.
 */
export function flowClick(code: unknown, clickedAt: unknown, now = new Date(), via?: unknown): { trybeCode?: string; trybeClickedAt?: string; trybeVia?: string } {
  const click = cleanTrybeClick(code, clickedAt, now, via);
  return click ? { trybeCode: click.code, trybeClickedAt: click.clickedAt, ...(click.via ? { trybeVia: click.via } : {}) } : {};
}

/** LP-341: the click for a new account after Google or Apple: the carried one or the sent one, the later. */
export function signupFlowClick(
  flow: { trybeCode?: string; trybeClickedAt?: string; trybeVia?: string },
  sent: { trybeCode?: string; trybeClickedAt?: string; trybeVia?: string },
  now = new Date(),
): TrybeClick | undefined {
  return latestClick(cleanTrybeClick(flow.trybeCode, flow.trybeClickedAt, now, flow.trybeVia), cleanTrybeClick(sent.trybeCode, sent.trybeClickedAt, now, sent.trybeVia));
}
