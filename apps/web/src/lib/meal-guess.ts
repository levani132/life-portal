import type { MealGuessProvider } from '@life-portal/shared-types';

/**
 * Spec 052: the person's agreement to send photos to the provider, kept on this device per
 * provider: changing the provider asks again. Sent with every guess; the API refuses without it.
 *
 * Two agreements (LP-80): `photo` for a label or leftovers photo, which is sent and not kept, and
 * `scan` for a meal photo, which is also kept 90 days in the person's own storage. The scan's has
 * its own key, so everyone is asked again with the new wording, and agreeing to a label photo
 * never stands in for it.
 */
const KEYS = { photo: 'lp.mealGuess.consent', scan: 'lp.mealScan.consent' } as const;
export type PhotoConsent = keyof typeof KEYS;

export function hasMealGuessConsent(provider: MealGuessProvider, kind: PhotoConsent = 'photo'): boolean {
  try {
    return window.localStorage.getItem(KEYS[kind]) === provider;
  } catch {
    return false;
  }
}

export function giveMealGuessConsent(provider: MealGuessProvider, kind: PhotoConsent = 'photo'): void {
  try {
    window.localStorage.setItem(KEYS[kind], provider);
  } catch {
    /* asked again next time */
  }
}

export const PROVIDER_NAME: Record<MealGuessProvider, string> = { anthropic: 'Anthropic', openai: 'OpenAI' };
