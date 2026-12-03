/**
 * LP-141: what lets `https://lifeportal.one/…` links open in the installed app instead of the
 * browser. Both lists are public facts about the app, not secrets, so they live here:
 *
 * - `ANDROID_CERT_SHA256`: the SHA-256 fingerprints of the certificates Android apps are signed
 *   with: Play's app signing key (Play Console → Test and release → App integrity → App signing)
 *   and, for builds installed outside Play, the upload key.
 * - `APPLE_APP_IDS`: `<Team ID>.one.lifeportal.app`, once the Apple Developer team exists.
 *
 * Served at `/.well-known/assetlinks.json` and `/.well-known/apple-app-site-association`; empty
 * lists serve valid files that claim nothing.
 */
export const ANDROID_PACKAGE = 'one.lifeportal.app';
export const ANDROID_CERT_SHA256: string[] = [];
export const APPLE_APP_IDS: string[] = [];

/** The paths a link opens in the app. Anything else (the API, legal pages) stays in the browser. */
export const APP_LINK_PATHS = ['/posts/*', '/@*', '/u/*', '/people/*', '/register', '/verify-email', '/reset-password', '/messages/*'];

export function assetLinks() {
  return ANDROID_CERT_SHA256.length
    ? [
        {
          relation: ['delegate_permission/common.handle_all_urls'],
          target: { namespace: 'android_app', package_name: ANDROID_PACKAGE, sha256_cert_fingerprints: ANDROID_CERT_SHA256 },
        },
      ]
    : [];
}

export function appleAppSiteAssociation() {
  return {
    applinks: {
      details: APPLE_APP_IDS.map((appID) => ({
        appIDs: [appID],
        components: APP_LINK_PATHS.map((path) => ({ '/': path })),
      })),
    },
    webcredentials: { apps: APPLE_APP_IDS },
  };
}

/**
 * The in-app path an opened link stands for, or `null` when it is not ours (another site) or is a
 * sign-in return (handled by the sign-in sheet that is waiting for it).
 */
export function inAppPath(address: string, site: string): string | null {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  if (url.protocol === 'one.lifeportal.app:') return null;
  const ours = new URL(site);
  const host = url.hostname.replace(/^www\./, '');
  if (url.protocol !== 'https:' || host !== ours.hostname.replace(/^www\./, '')) return null;
  return `${url.pathname}${url.search}${url.hash}` || '/';
}
