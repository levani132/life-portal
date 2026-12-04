import type { FoodPost, PublishedFood } from '@life-portal/shared-types';
import { matchesPostFilters, postNutrition, postSearchTypes, searchPattern } from './post-search';

const food = (over: Partial<PublishedFood> = {}): PublishedFood =>
  ({ key: 'f', name: 'Oats', unit: 'g', servingSize: 300, energyKcalPer100: 140, proteinMgPer100: 8000, carbMgPer100: 18_000, fatMgPer100: 3_600, ...over }) as PublishedFood;
const post = (over: Partial<FoodPost> = {}): FoodPost =>
  ({ id: 'p', items: [], media: [], topics: [], caption: '', title: '', ...over }) as unknown as FoodPost;

describe('post search', () => {
  it('reads one food per serving and a meal plan per day', () => {
    expect(postNutrition(post({ kind: 'food', items: [food()] }))).toEqual({ kcal: 420, proteinG: 24, carbG: 54, fatG: 10.8 });
    const plan = postNutrition(post({ kind: 'mealPlan', days: ['Mon', 'Tue'], totalKcal: 4000, totalMacros: { energyKcal: 4000, proteinG: 300, carbG: 400, fatG: 120 } }));
    expect(plan).toEqual({ kcal: 2000, proteinG: 150, carbG: 200, fatG: 60 });
    expect(postNutrition(post())).toBeNull();
  });

  it('names what a post is', () => {
    expect(postSearchTypes(post({ kind: 'meal' }))).toEqual(['meal']);
    expect(postSearchTypes(post({ kind: 'meal', recipe: { ingredients: '', method: '' } as never, media: [{}] as never }))).toEqual(['recipe', 'photo']);
    expect(postSearchTypes(post({ kind: 'mealPlan' }))).toEqual(['mealPlan']);
    expect(postSearchTypes(post({ training: { kind: 'plan' } as never }))).toEqual(['training']);
  });

  it('keeps a post only when every filter holds', () => {
    const oats = post({ kind: 'food', items: [food()], topics: [{ id: 'diet:high-protein', kind: 'diet', label: 'High protein', basis: '' }] });
    expect(matchesPostFilters(oats, { type: 'meal', diet: 'high-protein', maxKcal: 600, minProteinG: 20 })).toBe(true);
    expect(matchesPostFilters(oats, { maxKcal: 400 })).toBe(false);
    expect(matchesPostFilters(oats, { minProteinG: 30 })).toBe(false);
    expect(matchesPostFilters(oats, { diet: 'low-carb' })).toBe(false);
    expect(matchesPostFilters(oats, { type: 'training' })).toBe(false);
    // A post without food never passes a number filter.
    expect(matchesPostFilters(post({ caption: 'Run' }), { maxKcal: 600 })).toBe(false);
  });

  it('matches the words literally', () => {
    expect(searchPattern('a')).toBeUndefined();
    expect(searchPattern('  chicken  rice ')).toBe('chicken rice');
    expect(searchPattern('(1+1)*2')).toBe('\\(1\\+1\\)\\*2');
  });
});
