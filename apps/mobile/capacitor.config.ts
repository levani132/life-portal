import type { CapacitorConfig } from '@capacitor/cli';

/**
 * LP-70 / LP-130: the native iPhone and Android app. It carries its own copy of the web app
 * (`www/`, built by `node apps/web/scripts/build-native-bundle.mjs --mobile` before `cap sync`), so
 * it opens instantly and without a connection, and replaces that copy in the background when the
 * website publishes a newer one (`apps/web/src/lib/live-update.ts`). Addresses are mapped to the
 * bundle's files natively (`BundleRouter.swift`, `BundleWebViewClient.java`).
 *
 * `LP_APP_URL` (read when `cap sync` runs) instead opens a running website, for trying a change
 * from a laptop on the same Wi-Fi; never in a build for the stores. See docs/modules/native.md.
 */
const devUrl = process.env['LP_APP_URL']?.trim();

const config: CapacitorConfig = {
  appId: 'one.lifeportal.app',
  appName: 'LifePortal',
  webDir: 'www',
  // The web app's `isNativeApp()` reads the bridge; servers and screen tests read this.
  appendUserAgent: 'LifePortalApp',
  server: {
    ...(devUrl ? { url: devUrl, cleartext: devUrl.startsWith('http://') } : {}),
    // Every other host (the API excepted, which is fetched) opens in the system browser.
    allowNavigation: [],
  },
  ios: {
    // The page lays itself out with env(safe-area-inset-*), exactly as in Safari.
    contentInset: 'never',
    // LP-186: our `LpPushCenter` is the notification centre's delegate (taps, Reply, banners while
    // open). Left on, Capacitor's bridge takes the delegate over when it loads, and with no
    // Capacitor push plugin to hand them to, every tap was dropped: the app opened where it was.
    handleApplicationNotifications: false,
  },
  plugins: {
    SplashScreen: {
      // The web app hides it once it has drawn (NativeShell); this is the fallback.
      launchAutoHide: true,
      launchShowDuration: 3000,
      showSpinner: false,
    },
    Keyboard: {
      // The web app already handles the keyboard the way Safari and Chrome show it (LP-110):
      // keep that, instead of the shell resizing the web view underneath it.
      resize: 'none',
    },
    LiveUpdate: {
      // Bundles come from our own website (no Capawesome Cloud): only the manual calls are used.
      autoUpdateStrategy: 'none',
      // A bundle that has not called ready() ten seconds after starting is rolled back, and never
      // tried again.
      readyTimeout: 10000,
      autoBlockRolledBackBundles: true,
      autoDeleteBundles: true,
    },
  },
};

export default config;
