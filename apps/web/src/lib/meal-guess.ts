import type { MealGuessProvider } from '@life-portal/shared-types';

/**
 * Spec 052: the person's agreement to send meal photos to the provider, kept on this device per
 * provider: changing the provider asks again. Sent with every guess; the API refuses without it.
 */
const KEY = 'lp.mealGuess.consent';

export function hasMealGuessConsent(provider: MealGuessProvider): boolean {
  try {
    return window.localStorage.getItem(KEY) === provider;
  } catch {
    return false;
  }
}

export function giveMealGuessConsent(provider: MealGuessProvider): void {
  try {
    window.localStorage.setItem(KEY, provider);
  } catch {
    /* asked again next time */
  }
}

export const PROVIDER_NAME: Record<MealGuessProvider, string> = { anthropic: 'Anthropic', openai: 'OpenAI' };
