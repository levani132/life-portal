import { cleanBrand, friendlyFoodName, kcalLooksWrong, matchesAll, queryTerms, rankFoods, foodWords } from './food-search';

const food = (name: string, extra: Partial<Parameters<typeof rankFoods>[1][number]> = {}) => ({ name, energyKcalPer100: 100, ...extra });

describe('food search (LP-261)', () => {
  it('needs every word, in any order, with synonyms', () => {
    const terms = queryTerms('puree potato');
    expect(matchesAll(terms, foodWords('Potatoes, mashed, home-prepared'))).toBe(true);
    expect(matchesAll(terms, foodWords('Potato purée'))).toBe(true);
    expect(matchesAll(terms, foodWords('Pure Fruit Puree'))).toBe(false);
    expect(matchesAll(queryTerms('puree'), foodWords('Pure Potato'))).toBe(false);
    expect(matchesAll(queryTerms('yogurt'), foodWords('Greek yoghurt'))).toBe(true);
  });

  it('puts generic foods first, then exact and short names, then popular ones', () => {
    const ranked = rankFoods('puree potato', [
      food('Camp 31 ribs & potato purée', { brand: 'Camp 31' }),
      food('Potato purée', { brand: 'Tisch', uses: 2 }),
      food('Potatoes, mashed, home-prepared, whole milk added', { generic: true }),
      food('Pure Fruit Puree'),
    ]);
    expect(ranked.map((each) => each.name)).toEqual(['Potatoes, mashed, home-prepared, whole milk added', 'Potato purée', 'Camp 31 ribs & potato purée']);
  });

  it('puts the food itself before what it goes into', () => {
    const ranked = rankFoods('banana', [
      food('Snacks (banana chips)', { generic: true }),
      food('Melon (banana (navajo))', { generic: true }),
      food('Babyfood (apple-banana juice)', { generic: true }),
      food('Bananas (raw)', { generic: true }),
      food('Banana', { generic: true }),
    ]);
    expect(ranked.slice(0, 2).map((each) => each.name)).toEqual(['Banana', 'Bananas (raw)']);
  });

  it('leaves out numbers that cannot be right and shows the same food once', () => {
    expect(kcalLooksWrong({ energyKcalPer100: 540, proteinMgPer100: 2000, carbMgPer100: 15000, fatMgPer100: 0 })).toBe(true);
    expect(kcalLooksWrong({ energyKcalPer100: 83, proteinMgPer100: 2000, carbMgPer100: 15000, fatMgPer100: 1000 })).toBe(false);
    expect(kcalLooksWrong({ energyKcalPer100: 540 })).toBe(false);
    expect(kcalLooksWrong({ energyKcalPer100: 1200 })).toBe(true);
    const ranked = rankFoods('potato', [food('Potato'), food('POTATO'), food('Potato', { energyKcalPer100: 540, proteinMgPer100: 2000, carbMgPer100: 15000, fatMgPer100: 0 })]);
    expect(ranked).toHaveLength(1);
  });

  it('cleans brands and names', () => {
    expect(cleanBrand('xx:galicia')).toBe('Galicia');
    expect(cleanBrand('en:maggi, Nestlé')).toBe('Maggi');
    expect(cleanBrand('Betty Crocker')).toBe('Betty Crocker');
    expect(cleanBrand('unknown')).toBeUndefined();
    expect(friendlyFoodName('Potatoes, mashed, home-prepared, whole milk added')).toBe('Mashed potatoes (home-prepared, whole milk added)');
    expect(friendlyFoodName('Banana, raw')).toBe('Banana (raw)');
    expect(friendlyFoodName('Hummus')).toBe('Hummus');
  });
});

describe('LP-224: the lentils with impossible numbers', () => {
  it('are never ranked into a search', () => {
    const bad = { name: 'Lentils', energyKcalPer100: 1050, proteinMgPer100: 78_000, carbMgPer100: 186_000, fatMgPer100: 0 };
    expect(kcalLooksWrong(bad)).toBe(true);
    expect(rankFoods('lentils', [bad, { name: 'Lentils, cooked', energyKcalPer100: 116, proteinMgPer100: 9_000, carbMgPer100: 20_000, fatMgPer100: 400 }]).map((food) => food.name)).toEqual(['Lentils, cooked']);
  });
});
