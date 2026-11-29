import { cleanMealGuessItems, mealGuessCostMicros } from './meal-guess';

describe('meal guess (spec 052)', () => {
  it('prices a call in millionths of a dollar from the tokens used', () => {
    // 1,500 in and 400 out on a $0.10 / $0.50 model: 150 + 200 = 350 micro-dollars (0.035¢).
    expect(mealGuessCostMicros({ inputPerMillion: 0.1, outputPerMillion: 0.5 }, 1500, 400)).toBe(350);
    expect(mealGuessCostMicros({ inputPerMillion: 4, outputPerMillion: 20 }, 1500, 400)).toBe(14000);
    expect(mealGuessCostMicros({ inputPerMillion: 1, outputPerMillion: 1 }, -5, 0)).toBe(0);
  });

  it('keeps named items with an amount, clamps the numbers and stores milligrams', () => {
    const items = cleanMealGuessItems([
      { name: ' Grilled chicken breast ', searchTerm: 'chicken breast', amount: 152.4, unit: 'g', confidence: 1.4, per100: { energyKcal: 165, proteinG: 31.02, carbG: 0, fatG: 3.57 } },
      { name: 'Orange juice', amount: 250, unit: 'ml', per100: { energyKcal: 45 } },
      { name: '', amount: 10 },
      { name: 'No amount' },
      'not an object',
      { name: 'Huge', amount: 99999, per100: { energyKcal: 5000, proteinG: 500 } },
    ]);
    expect(items).toEqual([
      { name: 'Grilled chicken breast', searchTerm: 'chicken breast', amount: 152, unit: 'g', confidence: 1, per100: { energyKcal: 165, proteinMg: 31020, carbMg: 0, fatMg: 3570 } },
      { name: 'Orange juice', searchTerm: 'Orange juice', amount: 250, unit: 'ml', confidence: 0.5, per100: { energyKcal: 45, proteinMg: 0, carbMg: 0, fatMg: 0 } },
      { name: 'Huge', searchTerm: 'Huge', amount: 3000, unit: 'g', confidence: 0.5, per100: { energyKcal: 900, proteinMg: 100000, carbMg: 0, fatMg: 0 } },
    ]);
    expect(cleanMealGuessItems('nonsense')).toEqual([]);
  });
});
