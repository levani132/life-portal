import { Budget, searchWords, trustedBarcodeAnswer, usdaToResult } from './world-foods';

describe('world foods (spec 050)', () => {
  it('maps a USDA food per 100 g, in milligrams, and leaves a missing nutrient absent', () => {
    const result = usdaToResult({
      fdcId: 171705,
      description: 'Chicken, broilers or fryers, breast, meat only, cooked, roasted',
      foodNutrients: [
        { number: '208', amount: 165, unitName: 'KCAL' },
        { number: '203', amount: 31.02, unitName: 'G' },
        { number: '204', amount: 3.57, unitName: 'G' },
        { number: '205', amount: 0, unitName: 'G' },
        { number: '307', amount: 74, unitName: 'MG' },
      ],
    });
    expect(result).toMatchObject({ code: '171705', unit: 'g', servingSize: 100, energyKcalPer100: 165, proteinMgPer100: 31020, fatMgPer100: 3570, carbMgPer100: 0, sodiumMgPer100: 74 });
    expect(result).not.toHaveProperty('fibreMgPer100');
    expect(result?.attribution).toContain('fdc.nal.usda.gov/food-details/171705');
  });

  it('takes Atwater energy when 208 is missing, then kJ, and skips a food with no energy', () => {
    expect(usdaToResult({ fdcId: 1, description: 'Lentils', foodNutrients: [{ number: '957', amount: 116, unitName: 'KCAL' }] })?.energyKcalPer100).toBe(116);
    expect(usdaToResult({ fdcId: 2, description: 'Oats', foodNutrients: [{ number: '268', amount: 1632, unitName: 'kJ' }] })?.energyKcalPer100).toBe(390);
    expect(usdaToResult({ fdcId: 3, description: 'Water', foodNutrients: [{ number: '203', amount: 0, unitName: 'G' }] })).toBeUndefined();
    expect(usdaToResult({ description: 'No id', foodNutrients: [{ number: '208', amount: 1, unitName: 'KCAL' }] })).toBeUndefined();
  });

  it('finds a name by the start of its words, accents and punctuation aside', () => {
    expect(searchWords('Crème fraîche, 30%', 'Président')).toEqual(['creme', 'fraiche', '30', 'president']);
  });

  it('spends a server-wide budget per sliding minute', () => {
    let now = 0;
    const budget = new Budget(2, () => now);
    expect([budget.take(), budget.take(), budget.take()]).toEqual([true, true, false]);
    now = 60_001;
    expect(budget.take()).toBe(true);
  });
});

describe('impossible numbers from the world database (LP-224)', () => {
  const lentils = { code: '3560070123456', name: 'Lentilles', unit: 'g' as const, attribution: 'Source: Open Food Facts', brand: 'Marconi Brand', energyKcalPer100: 1050, proteinMgPer100: 78_000, carbMgPer100: 186_000, fatMgPer100: 0, worldId: 'abc' };

  it('answers a product with 1050 kcal and 186 g carbs per 100 g without its numbers', () => {
    const answer = trustedBarcodeAnswer(lentils);
    expect(answer.available).toBe(true);
    expect(answer.reason).toContain('cannot be right');
    expect(answer.result).toEqual({ code: lentils.code, name: 'Lentilles', unit: 'g', attribution: lentils.attribution, brand: 'Marconi Brand' });
  });

  it('passes a product with believable numbers through untouched', () => {
    const fine = { ...lentils, energyKcalPer100: 116, proteinMgPer100: 9_000, carbMgPer100: 20_000, fatMgPer100: 400 };
    expect(trustedBarcodeAnswer(fine)).toEqual({ available: true, result: fine });
  });
});
