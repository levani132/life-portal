import type { CapacitorConfig } from '@capacitor/cli';

/**
 * LP-70: the native iPhone and Android app. For now the shell opens the live web app (`APP_URL`,
 * lifeportal.one by default) inside a native web view, so every web deploy reaches the app at
 * once and the app talks to the same API with the same session cookie. LP-130 replaces this with
 * a bundled copy of the web app plus live updates, for a fast and offline start.
 *
 * `LP_APP_URL` points a build at another deployment (a preview, or a laptop on the same Wi-Fi);
 * it is read when `cap sync` runs, so it is baked into that build. See docs/modules/native.md.
 */
const appUrl = process.env['LP_APP_URL']?.trim() || 'https://lifeportal.one';
const appHost = new URL(appUrl).host;

const config: CapacitorConfig = {
  appId: 'one.lifeportal.app',
  appName: 'LifePortal',
  // Only the page shown when the app cannot be reached (`server.errorPath`); LP-130 puts the app here.
  webDir: 'www',
  // The web app's `isNativeApp()` reads the bridge; servers and screen tests read this.
  appendUserAgent: 'LifePortalApp',
  server: {
    url: appUrl,
    // Anything on another host (Paddle, Google, a link in a post) opens in the system browser.
    allowNavigation: [appHost],
    errorPath: 'offline.html',
    cleartext: appUrl.startsWith('http://'),
  },
  ios: {
    // The page lays itself out with env(safe-area-inset-*), exactly as in Safari.
    contentInset: 'never',
  },
  plugins: {
    SplashScreen: {
      // The web app hides it once it has drawn (NativeShell); this is the fallback.
      launchAutoHide: true,
      launchShowDuration: 4000,
      showSpinner: false,
    },
    Keyboard: {
      // The web app already handles the keyboard the way Safari and Chrome show it (LP-110):
      // keep that, instead of the shell resizing the web view underneath it.
      resize: 'none',
    },
  },
};

export default config;
