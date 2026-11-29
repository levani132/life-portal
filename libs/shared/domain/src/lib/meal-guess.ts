import type { MealGuessItemRaw, MealGuessModel } from '@life-portal/shared-types';

/**
 * Spec 052: what one call cost, in millionths of a US dollar, from the tokens the provider
 * reported and the model's published prices. Integer, like every money figure (principle II).
 */
export function mealGuessCostMicros(model: Pick<MealGuessModel, 'inputPerMillion' | 'outputPerMillion'>, inputTokens: number, outputTokens: number): number {
  // $ per million tokens × tokens = millionths of a dollar.
  return Math.round(model.inputPerMillion * Math.max(0, inputTokens) + model.outputPerMillion * Math.max(0, outputTokens));
}

const clamp = (value: unknown, min: number, max: number): number | undefined => {
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : undefined;
};

/**
 * A model's answer, checked: whatever it returned is untrusted input. Items without a name or an
 * amount are dropped; numbers are clamped to what a plate of food can hold; the estimate's
 * macros are whole milligrams and whole kcal (principle II), and at most 25 items are kept.
 */
export function cleanMealGuessItems(raw: unknown): MealGuessItemRaw[] {
  const list = Array.isArray(raw) ? raw : [];
  const items: MealGuessItemRaw[] = [];
  for (const entry of list.slice(0, 25)) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    const name = typeof row['name'] === 'string' ? row['name'].trim().slice(0, 120) : '';
    const amount = clamp(row['amount'], 1, 3000);
    if (!name || amount == null) continue;
    const per100 = (row['per100'] && typeof row['per100'] === 'object' ? row['per100'] : {}) as Record<string, unknown>;
    const grams = (key: string) => Math.round((clamp(per100[key], 0, 100) ?? 0) * 1000);
    items.push({
      name,
      searchTerm: (typeof row['searchTerm'] === 'string' && row['searchTerm'].trim() ? row['searchTerm'] : name).trim().slice(0, 60),
      amount: Math.round(amount),
      unit: row['unit'] === 'ml' ? 'ml' : 'g',
      confidence: Math.round((clamp(row['confidence'], 0, 1) ?? 0.5) * 100) / 100,
      per100: {
        energyKcal: Math.round(clamp(per100['energyKcal'], 0, 900) ?? 0),
        proteinMg: grams('proteinG'),
        carbMg: grams('carbG'),
        fatMg: grams('fatG'),
      },
    });
  }
  return items;
}
