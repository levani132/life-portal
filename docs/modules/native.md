# Native apps (LP-44)

The iPhone and Android apps are a Capacitor shell around the web app (`apps/mobile`). The map of
the work is LP-44 on the team board: foundation (LP-145 builds and releases, LP-70 the shell,
LP-130 speed, LP-140 native feel, LP-142 secure session), what review requires (LP-139 Sign in
with Apple, LP-71 in-app subscriptions, LP-74 store listings), native replacements (camera, push,
glass chrome, wallpaper, links), health and training, offline, then widgets and the watch.

## The shell (LP-70)

- **`apps/mobile`** is an Nx project (`project.json`, so the Capacitor CLI accepts the monorepo)
  holding `capacitor.config.ts`, the generated `android/` and `ios/` projects, `www/` and
  `assets/`. Run the CLI from that folder: `npx cap sync` after changing the config or a plugin.
- **Capacitor 8.3.7**, not 9: 9.0.0 came out on 2026-11-30, its CLI needs Node 24 (this repo is
  pinned to 22 for Atlas, see `package.json`) and plugins (RevenueCat, health) have not caught up.
  Upgrade once they have. iOS uses Swift Package Manager (`ios/App/CapApp-SPM`), no CocoaPods.
- **App id `one.lifeportal.app`**, name LifePortal, iOS 15+, Android 7+ (minSdk 24), targetSdk 36.
- **It opens the live web app** (`server.url`, `https://lifeportal.one`; `LP_APP_URL` at
  `cap sync` points a build elsewhere). Every web deploy reaches the app at once, and it talks to
  the same API with the same `HttpOnly` session cookie, kept in the app's own web storage. Other
  hosts (Paddle, Google, links in posts) open in the system browser (`allowNavigation`). When the
  site cannot be reached the shell shows `www/offline.html` (`server.errorPath`). LP-130 replaces
  this with a bundled copy plus live updates, for a fast and offline start.
- **Plugins now:** App, Keyboard (`resize: 'none'`: the web app already handles the keyboard the
  way the browsers show it, LP-110), SplashScreen (hidden by the web app once drawn, else after
  4 s), StatusBar. Haptics and the rest come with LP-140.
- **Icons and launch screen** come from `assets/` (the web icon's mark on `#0C0E14`):
  `npm i --no-save sharp && node apps/mobile/assets/make-icons.cjs` rewrites every size in both
  projects.

## What the web app does inside it

`lib/native.ts`: `nativePlatform()` / `isNativeApp()` read the bridge Capacitor injects before
the page's scripts; the shell also appends `LifePortalApp` to the user agent for servers and screen
tests. `NativeShell` (mounted by the root layout) sets `<html data-native="ios|android">` and
hides the launch screen. Inside the app:

- **No service worker** and **no web push**: `pushSupport()` answers `'native'`, the "get
  notified" offer never opens and Settings says notifications come with an app update (LP-134).
- **No Google button**: Google refuses OAuth in an app's web view (`disallowed_useragent`);
  native Google and Apple sign-in are LP-139.
- **No Paddle checkout**: `usePlusCheckout()` reports billing unavailable, because both stores
  allow only their own payments in an app. Plus is sold there through RevenueCat (LP-71); the free
  week still starts in the app.
- In the app there is no iOS 26 Home Screen blur, so `--top-chrome` is just the safe area (the
  `display-mode: standalone` rule does not match a native web view).

## Builds (LP-145)

`.github/workflows/native.yml` runs when `apps/mobile/**` changes, or by hand (Actions → native →
Run workflow): Android `assembleDebug` on Linux, uploading `LifePortal-android-debug` (an APK that
installs on any Android phone with "install unknown apps" allowed), and an unsigned iOS simulator
build on macOS (to catch a broken project; macOS minutes cost ten times Linux ones). The Android
`versionCode` is `LP_BUILD_NUMBER` (the run number); `versionName` is `LP_APP_VERSION`.

Still to come with the store accounts: signing (keys as CI secrets, never in the repository),
TestFlight and Play internal testing on every push to a release branch, crash reports.
The sandbox Claude works in cannot reach Google's Android repositories, so Android is built only
in CI.

## Accounts

The owner publishes as an individual (Georgian individual entrepreneur), so the stores show the
owner's name as the developer. Google Play's personal accounts must run a closed test with at
least 12 testers for 14 days before the first production release. Subscriptions in the apps are
the stores' own (RevenueCat), not Paddle.
