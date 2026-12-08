import type { NutritionProfile, WeighIn } from '@life-portal/shared-types';

/**
 * LP-218: whether the person has already given any of the numbers the food targets need. A new
 * account has none, so setup must not tell it that its "saved numbers are filled in".
 */
export function hasSavedBodyNumbers(profile: NutritionProfile, weights: readonly WeighIn[] = []): boolean {
  return Boolean(
    weights.length ||
      profile.sex ||
      profile.heightCm ||
      profile.birthDate ||
      profile.everydayMovement ||
      profile.targetWeightGrams,
  );
}
