/**
 * LP-145: puts a signed bundle on a Google Play track through the Play Developer API, with the
 * service account in PLAY_SERVICE_ACCOUNT_JSON. Written here rather than taken from a third-party
 * action, so the key never passes through code we have not read.
 *
 *   node apps/mobile/scripts/play-upload.mjs <bundle.aab> <version> [track]
 *
 * The track defaults to `internal`; the release is complete there (testers get it at once).
 * Production stays a person's decision in the Play Console (the service account is not allowed it).
 */
import { createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';

const PACKAGE = 'one.lifeportal.app';
const API = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PACKAGE}`;
const UPLOAD = `https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/${PACKAGE}`;

const [bundlePath, version, track = 'internal'] = process.argv.slice(2);
if (!bundlePath || !version) throw new Error('Usage: play-upload.mjs <bundle.aab> <version> [track]');
const account = JSON.parse(process.env.PLAY_SERVICE_ACCOUNT_JSON ?? '');

const base64url = (value) => Buffer.from(value).toString('base64url');

async function token() {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64url(
    JSON.stringify({ iss: account.client_email, scope: 'https://www.googleapis.com/auth/androidpublisher', aud: account.token_uri, iat: now, exp: now + 3600 }),
  );
  const signature = createSign('RSA-SHA256').update(`${header}.${claims}`).sign(account.private_key).toString('base64url');
  const response = await fetch(account.token_uri, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${header}.${claims}.${signature}` }),
  });
  if (!response.ok) throw new Error(`Google sign-in failed: ${response.status} ${await response.text()}`);
  return (await response.json()).access_token;
}

async function call(auth, url, init = {}) {
  const response = await fetch(url, { ...init, headers: { authorization: `Bearer ${auth}`, ...init.headers } });
  const text = await response.text();
  if (!response.ok) throw new Error(`${init.method ?? 'GET'} ${url.replace(API, '').replace(UPLOAD, '')}: ${response.status} ${text}`);
  return text ? JSON.parse(text) : {};
}

const auth = await token();
const edit = await call(auth, `${API}/edits`, { method: 'POST' });
const uploaded = await call(auth, `${UPLOAD}/edits/${edit.id}/bundles?uploadType=media`, {
  method: 'POST',
  headers: { 'content-type': 'application/octet-stream' },
  body: readFileSync(bundlePath),
});
await call(auth, `${API}/edits/${edit.id}/tracks/${track}`, {
  method: 'PUT',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    track,
    releases: [{ name: version, versionCodes: [String(uploaded.versionCode)], status: 'completed', releaseNotes: [{ language: 'en-US', text: `LifePortal ${version}` }] }],
  }),
});
await call(auth, `${API}/edits/${edit.id}:commit`, { method: 'POST' });
console.log(`Version ${version} (build ${uploaded.versionCode}) is on the ${track} track.`);
