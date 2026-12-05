import { createHash, generateKeyPairSync, sign, verify } from 'node:crypto';
import { appleClientSecret, openSecret, resetAppleKeysForTests, sealSecret, verifyAppleIdToken, verifyAppleNotice } from './apple-client';
import { nameFrom } from './apple-auth.service';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
const fakeFetch = (async () => new Response(JSON.stringify({ keys: [jwk] }), { status: 200 })) as typeof fetch;

function token(claims: Record<string, unknown>, kid = 'k1'): string {
  const head = Buffer.from(JSON.stringify({ alg: 'RS256', kid })).toString('base64url');
  const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const signature = sign('RSA-SHA256', Buffer.from(`${head}.${body}`), privateKey).toString('base64url');
  return `${head}.${body}.${signature}`;
}

const now = Date.UTC(2026, 11, 3);
const base = { iss: 'https://appleid.apple.com', aud: 'one.lifeportal.app', sub: '001.abc', exp: now / 1000 + 600, email: 'X@privaterelay.appleid.com', email_verified: 'true', is_private_email: 'true' };
const hashed = (value: string) => createHash('sha256').update(value).digest('hex');

beforeEach(() => resetAppleKeysForTests());

it('accepts a token Apple signed, with the hashed nonce the iPhone sends', async () => {
  const claims = await verifyAppleIdToken(token({ ...base, nonce: hashed('n1') }), { audiences: ['one.lifeportal.app'], expectedNonce: 'n1', now }, fakeFetch);
  expect(claims).toEqual({ sub: '001.abc', email: 'x@privaterelay.appleid.com', emailVerified: true, privateEmail: true, audience: 'one.lifeportal.app' });
});

it('accepts the plain nonce Apple’s web page sends', async () => {
  await expect(verifyAppleIdToken(token({ ...base, nonce: 'n1' }), { audiences: ['one.lifeportal.app'], expectedNonce: 'n1', now }, fakeFetch)).resolves.toMatchObject({ sub: '001.abc' });
});

it.each([
  ['another audience', { aud: 'com.someone.else' }],
  ['another issuer', { iss: 'https://evil.example' }],
  ['an expired token', { exp: now / 1000 - 120 }],
  ['another nonce', { nonce: 'other' }],
])('refuses %s', async (_label, change) => {
  await expect(verifyAppleIdToken(token({ ...base, nonce: 'n1', ...change }), { audiences: ['one.lifeportal.app'], expectedNonce: 'n1', now }, fakeFetch)).rejects.toThrow();
});

it('refuses a token signed by any other key', async () => {
  const other = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
  const head = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'k1' })).toString('base64url');
  const body = Buffer.from(JSON.stringify({ ...base, nonce: 'n1' })).toString('base64url');
  const forged = `${head}.${body}.${sign('RSA-SHA256', Buffer.from(`${head}.${body}`), other).toString('base64url')}`;
  await expect(verifyAppleIdToken(forged, { audiences: ['one.lifeportal.app'], expectedNonce: 'n1', now }, fakeFetch)).rejects.toThrow('Bad signature');
});

it('signs the client secret with the team key (ES256)', () => {
  const pair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const config = { teamId: 'TEAM', keyId: 'KEY', privateKey: pair.privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(), bundleId: 'one.lifeportal.app' };
  const jwt = appleClientSecret(config, 'one.lifeportal.app', now);
  const [head, body, signature] = jwt.split('.') as [string, string, string];
  expect(JSON.parse(Buffer.from(head, 'base64url').toString())).toEqual({ alg: 'ES256', kid: 'KEY' });
  expect(JSON.parse(Buffer.from(body, 'base64url').toString())).toMatchObject({ iss: 'TEAM', sub: 'one.lifeportal.app', aud: 'https://appleid.apple.com' });
  expect(verify('sha256', Buffer.from(`${head}.${body}`), { key: pair.publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url'))).toBe(true);
});

it('seals the refresh token, and a changed secret cannot open it', () => {
  const sealed = sealSecret('r.token', 's1');
  expect(sealed).not.toContain('r.token');
  expect(openSecret(sealed, 's1')).toBe('r.token');
  expect(openSecret(sealed, 's2')).toBeUndefined();
});

it('reads the name Apple’s web page sends once', () => {
  expect(nameFrom(JSON.stringify({ name: { firstName: 'Ana', lastName: 'B' } }))).toBe('Ana B');
  expect(nameFrom('not json')).toBeUndefined();
  expect(nameFrom(undefined)).toBeUndefined();
});

describe('Apple’s server-to-server notices (LP-139)', () => {
  const notice = (events: unknown, change: Record<string, unknown> = {}) =>
    token({ iss: 'https://appleid.apple.com', aud: 'one.lifeportal.app', iat: now / 1000 - 5, events: JSON.stringify(events), ...change });

  it('reads a notice Apple signed for us', async () => {
    await expect(verifyAppleNotice(notice({ type: 'consent-revoked', sub: '001.abc', event_time: now }), { audiences: ['one.lifeportal.app'], now }, fakeFetch)).resolves.toEqual({ type: 'consent-revoked', sub: '001.abc' });
  });

  it.each([
    ['another audience', { aud: 'com.someone.else' }],
    ['another issuer', { iss: 'https://evil.example' }],
    ['an old notice (a replay)', { iat: now / 1000 - 2 * 24 * 3600 }],
  ])('refuses %s', async (_label, change) => {
    await expect(verifyAppleNotice(notice({ type: 'account-delete', sub: '001.abc' }, change), { audiences: ['one.lifeportal.app'], now }, fakeFetch)).rejects.toThrow();
  });

  it('refuses an unknown event, and a notice signed by anyone else', async () => {
    await expect(verifyAppleNotice(notice({ type: 'something-else', sub: '001.abc' }), { audiences: ['one.lifeportal.app'], now }, fakeFetch)).rejects.toThrow(/Unknown event/);
    const forged = notice({ type: 'account-delete', sub: '001.abc' }).split('.');
    forged[2] = sign('RSA-SHA256', Buffer.from(`${forged[0]}.${forged[1]}`), generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey).toString('base64url');
    await expect(verifyAppleNotice(forged.join('.'), { audiences: ['one.lifeportal.app'], now }, fakeFetch)).rejects.toThrow(/signature/);
  });
});
