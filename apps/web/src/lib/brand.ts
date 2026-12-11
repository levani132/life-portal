/**
 * The app's name, in one place. Everything that says the name to a person reads it from here, so
 * a rename (or a different name for one market) is this file, not a search through the code.
 *
 * One thing deliberately does not use it: anything already sent or stored, which must keep matching.
 */

/** The name as written in a sentence. */
export const APP_NAME = 'Life Portal';

/** The name as the wordmark writes it: one word. */
export const APP_WORDMARK = 'LifePortal';

/**
 * Who runs the app, as the terms and the privacy policy name them: IE Ani Beroshvili, the
 * Georgian individual entrepreneur whose D-U-N-S the store accounts use (owner, 2026-12-03),
 * until a company replaces it. Her registration number is deliberately not shown. The law asks a privacy
 * policy to say who is responsible for the data, so keep both lines true.
 */
export const LEGAL_OPERATOR = 'Individual Entrepreneur Ani Beroshvili';
export const LEGAL_ADDRESS = '36 Afkhazeti St, Tbilisi, Georgia';
export const SUPPORT_EMAIL = 'support@lifeportal.one';
export const PRIVACY_EMAIL = 'privacy@lifeportal.one';

/**
 * LP-287: the iPhone app on the App Store, shown on `/join` once the account exists.
 * Unset until the app's App Store page is live: set `NEXT_PUBLIC_APP_STORE_URL` to the real
 * `https://apps.apple.com/app/…/id…` address (no code change needed). While it is unset, `/join`
 * offers only the web, never a dead store link.
 */
export const APP_STORE_URL: string | undefined = process.env.NEXT_PUBLIC_APP_STORE_URL || undefined;

/**
 * LP-342: the Android app on Google Play (`one.lifeportal.app`), shown on `/join` beside or instead
 * of the App Store. Unset while the app is on Play's internal testing only: set
 * `NEXT_PUBLIC_PLAY_STORE_URL` to `https://play.google.com/store/apps/details?id=one.lifeportal.app`
 * once it is public. Unset means no button.
 */
export const PLAY_STORE_URL: string | undefined = process.env.NEXT_PUBLIC_PLAY_STORE_URL || undefined;
