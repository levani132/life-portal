/**
 * LP-141: what lets `https://lifeportal.one/…` links open in the installed app instead of the
 * browser. Both lists are public facts about the app, not secrets, so they live here:
 *
 * - `ANDROID_CERT_SHA256`: the SHA-256 fingerprints of the certificates Android apps are signed
 *   with: Play's app signing key (Play Console → Test and release → App integrity → App signing)
 *   and, for builds installed outside Play, the upload key.
 * - `APPLE_APP_IDS`: `<Team ID>.one.lifeportal.app` (Team ID SV43ML6496, the paid team, LP-185).
 *
 * Served at `/.well-known/assetlinks.json` and `/.well-known/apple-app-site-association`; empty
 * lists serve valid files that claim nothing.
 */
export const ANDROID_PACKAGE = 'one.lifeportal.app';
export const ANDROID_CERT_SHA256: string[] = [
  // Play's current app signing key, classical certificate: what Play-installed builds carry.
  '00:5D:07:20:3D:78:C9:0B:5B:FF:E0:70:B6:55:FE:A2:64:2E:8F:F8:C5:A7:D0:F6:5D:63:93:46:C9:64:33:65',
  // Play's current app signing key, post-quantum certificate (2026-12-03).
  'CB:41:45:D7:51:BE:53:2F:C8:E8:0A:16:1E:5E:8D:EC:EA:8B:4B:FD:31:A1:3C:EB:28:C3:E8:24:63:3D:A2:1C',
  // The upload key: builds installed outside Play.
  'C6:D4:1E:56:42:10:96:63:B3:F9:F8:88:98:3B:F8:67:74:70:F3:A6:6E:F4:06:68:58:8E:75:B6:49:F3:43:94',
  // Play's previous app signing key (first used 2026-12-03): builds already installed from Play.
  'BB:E8:D3:73:4C:13:65:C4:9B:64:D5:8A:FF:97:22:AD:C1:5D:29:8C:ED:9C:A4:E2:C8:6B:73:54:0D:CC:F7:4F',
];
export const APPLE_APP_IDS: string[] = ['SV43ML6496.one.lifeportal.app'];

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
