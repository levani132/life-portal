# Feature Specification: Cookie consent on the website

**Feature Branch**: `claude/eloquent-fermat-cz2s4d` (main)

**Created**: 2026-12-08

**Status**: Built (LP-290)

**Input**: Owner, 2026-12-08: Trybe's attribution pixel (a third-party tracking script served from
`track.lifeportal.one`) is coming to the public pages for creator marketing (LP-287). In the EU it
may only load after consent. This feature builds the consent, not the pixel.

## Goal

A visitor to the public website is asked once, with two equal choices, whether a marketing cookie
may credit the creator who sent them. Nothing marketing loads before "Accept". The choice can be
changed at any time.

## Decisions (owner)

1. A banner on the public website pages only: home, sign-in, sign-up, pricing, for trainers,
   support, the legal pages and the coming creator/join pages (`/join`). Signed out only. Never in
   the native apps (`NATIVE_BUILD`, `html[data-app]`, `html[data-native]`), never on signed-in
   screens.
2. "Accept" and "Only necessary": same style, same size, side by side; no pre-ticked boxes. Short
   text with a link to `/privacy#cookies`. Theme roles only, light and dark, phone first; a bar at
   the bottom on a phone that never covers the sign-up button (a spacer under the page), a box at
   the bottom right on `desk:`.
3. The choice is kept on the device: `localStorage['lp.consent'] = { v, marketing, at }`. Asked
   again when `v` changes or after 365 days. "Cookie settings" (public pages' footer, privacy
   policy) reopens the banner.
4. Nothing marketing loads before consent: `onMarketingConsent(callback)` is the only door, and
   LP-287 uses it.

## Data

None on the server. One device key, `lp.consent` (first-party, necessary: it records the choice).

## Endpoints

None.

## Web

- `apps/web/src/lib/consent.ts`: `getConsent()`, `setConsent(marketing)`, `marketingAllowed()`,
  `onConsentChange(cb)` (this tab by `lp:consent`, other tabs by `storage`),
  `onMarketingConsent(cb)` (once, at once or when given; never in the apps), `consentPath()`,
  `consentApplies()`, `openConsentSettings()` / `onConsentOpen()`.
- `apps/web/src/components/consent-banner.tsx`: `ConsentBanner` (mounted once in the root layout)
  and `CookieSettingsLink`.

## Privacy

The privacy policy gains section 3, "Cookies and similar storage": necessary storage (sign-in,
settings, offline data, the choice itself) and the optional marketing cookie (Trybe attribution,
public pages only, only with consent, a random visitor ID tied to the creator link), Trybe among
the companies in section 6, and consent as its legal ground. `LEGAL_VERSION` 2026-12-27.

## Tests

- `apps/web/src/lib/consent.spec.ts`: stored choice, versions, expiry, the apps, the callback once.
- `apps/web/src/components/consent-banner.spec.tsx`: shown, answered, not shown signed in, on an
  app screen or in the apps, reopened from Cookie settings.
- `e2e/tests/23-cookie-consent.spec.ts`: shown on `/register` at phone size (light and dark,
  accessibility checks), the sign-up button above the bar, hidden after a choice, changed from
  Cookie settings, not shown signed in.
