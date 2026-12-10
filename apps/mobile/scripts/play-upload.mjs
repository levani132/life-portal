/**
 * LP-145: puts a signed bundle on a Google Play track through the Play Developer API. The access
 * token (PLAY_ACCESS_TOKEN) is the play-publisher service account's, for one run, obtained by
 * GitHub's own sign-in (Workload Identity Federation): there is no key file anywhere.
 *
 *   node apps/mobile/scripts/play-upload.mjs <bundle.aab> <version> [track] [mapping.txt]
 *
 * LP-316: with R8's mapping file, Play's crash reports show the real class and method names.
 *
 * The track defaults to `internal`; the release is complete there (testers get it at once).
 * Production stays a person's decision in the Play Console (the service account is not allowed it).
 */
import { existsSync, readFileSync } from 'node:fs';

const PACKAGE = 'one.lifeportal.app';
const API = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PACKAGE}`;
const UPLOAD = `https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/${PACKAGE}`;

const [bundlePath, version, track = 'internal', mappingPath] = process.argv.slice(2);
if (!bundlePath || !version) throw new Error('Usage: play-upload.mjs <bundle.aab> <version> [track] [mapping.txt]');
const auth = process.env.PLAY_ACCESS_TOKEN;
if (!auth) throw new Error('PLAY_ACCESS_TOKEN is not set');

async function call(auth, url, init = {}) {
  const response = await fetch(url, { ...init, headers: { authorization: `Bearer ${auth}`, ...init.headers } });
  const text = await response.text();
  if (!response.ok) throw new Error(`${init.method ?? 'GET'} ${url.replace(API, '').replace(UPLOAD, '')}: ${response.status} ${text}`);
  return text ? JSON.parse(text) : {};
}

const edit = await call(auth, `${API}/edits`, { method: 'POST' });
const uploaded = await call(auth, `${UPLOAD}/edits/${edit.id}/bundles?uploadType=media`, {
  method: 'POST',
  headers: { 'content-type': 'application/octet-stream' },
  body: readFileSync(bundlePath),
});
if (mappingPath && existsSync(mappingPath)) {
  await call(auth, `${UPLOAD}/edits/${edit.id}/apks/${uploaded.versionCode}/deobfuscationFiles/proguard?uploadType=media`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream' },
    body: readFileSync(mappingPath),
  });
}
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
