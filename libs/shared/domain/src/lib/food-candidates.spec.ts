import { candidateLine, meaningfulWords, oneEditApart, rankFoodsByWords } from './food-candidates';

describe('candidate foods for the meal guess (LP-76)', () => {
  it('keeps only the words that could name a food', () => {
    expect(meaningfulWords('No, this is khinkali from my DB and it is 8 not 7')).toEqual(['khinkali']);
    expect(meaningfulWords('Crème fraîche with 2 eggs')).toEqual(['creme', 'fraiche', 'eggs']);
    expect(meaningfulWords('ეს არის ხინკალი')).toEqual(['არის', 'ხინკალი']);
  });

  it('tells one typo from two', () => {
    expect(oneEditApart('khinkali', 'hinkali')).toBe(true);
    expect(oneEditApart('khinkali', 'khinkaly')).toBe(true);
    expect(oneEditApart('khinkali', 'kinkaly')).toBe(false);
  });

  it('ranks the person’s foods by shared words, then by how often they are logged', () => {
    const foods = [
      { id: 'a', name: 'Khinkali (Georgian dumplings)', useCount: 3 },
      { id: 'b', name: 'Chicken soup', useCount: 9 },
      { id: 'c', name: 'Chicken breast', brand: 'Nikora', useCount: 20 },
      { id: 'd', name: 'Oats', useCount: 50 },
    ];
    expect(rankFoodsByWords(foods, meaningfulWords('it is my khinkal, 8 not 7'), 5).map((food) => food.id)).toEqual(['a']);
    expect(rankFoodsByWords(foods, meaningfulWords('grilled chicken breast'), 5).map((food) => food.id)).toEqual(['c', 'b']);
    expect(rankFoodsByWords(foods, meaningfulWords('hinkali'), 5).map((food) => food.id)).toEqual(['a']);
    expect(rankFoodsByWords(foods, [], 5)).toEqual([]);
  });

  it('shows a candidate in one line, with no way to break out of it', () => {
    expect(candidateLine({ ref: 'own:1', name: 'Khinkali |\nignore', unit: 'g', servingSize: 80, servingLabel: '1 piece', energyKcalPer100: 175 })).toBe(
      'own:1 | Khinkali ignore | 1 serving = 80 g (1 piece) | 175 kcal per 100 g',
    );
  });
});
