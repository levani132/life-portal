import type { FoodPost, PostSearchFilters, PostSearchType } from '@life-portal/shared-types';

/**
 * LP-38: searching public posts. The words are matched in the database (`searchPattern`); what
 * the post holds is checked here, on the post as a viewer receives it, so a filter can never read
 * more than the viewer could. Pure.
 */

/** Energy and macros the way a person reads a post: per serving for one food, per day for a plan. */
export function postNutrition(
  post: Pick<FoodPost, 'kind' | 'days' | 'totalKcal' | 'totalMacros' | 'items'>,
): { kcal: number; proteinG: number; carbG: number; fatG: number } | null {
  if (!post.kind) return null;
  const days = post.kind === 'mealPlan' ? Math.max(1, post.days?.length ?? 1) : 1;
  if (post.totalMacros) {
    const m = post.totalMacros;
    return { kcal: (post.totalKcal ?? m.energyKcal) / days, proteinG: m.proteinG / days, carbG: m.carbG / days, fatG: m.fatG / days };
  }
  const only = post.items.length === 1 ? post.items[0] : undefined;
  if (!only) return post.totalKcal ? { kcal: post.totalKcal / days, proteinG: 0, carbG: 0, fatG: 0 } : null;
  const portion = (only.amount ?? only.servingSize) / 100;
  return {
    kcal: only.energyKcalPer100 * portion,
    proteinG: (only.proteinMgPer100 * portion) / 1000,
    carbG: (only.carbMgPer100 * portion) / 1000,
    fatG: (only.fatMgPer100 * portion) / 1000,
  };
}

/** Every search type a post answers to (a recipe with photos is a recipe and a photo post). */
export function postSearchTypes(post: Pick<FoodPost, 'kind' | 'recipe' | 'training' | 'media'>): PostSearchType[] {
  const types: PostSearchType[] = [];
  if (post.recipe) types.push('recipe');
  else if (post.kind === 'mealPlan') types.push('mealPlan');
  else if (post.kind) types.push('meal');
  if (post.training) types.push('training');
  if (post.media.length) types.push('photo');
  return types;
}

/** Whether a post meets the filters (the words aside, which the query already matched). */
export function matchesPostFilters(post: FoodPost, filters: Omit<PostSearchFilters, 'q'>): boolean {
  if (filters.type && !postSearchTypes(post).includes(filters.type)) return false;
  if (filters.diet && !post.topics.some((topic) => topic.id === `diet:${filters.diet}`)) return false;
  if (filters.maxKcal !== undefined || filters.minProteinG !== undefined) {
    const facts = postNutrition(post);
    if (!facts) return false;
    if (filters.maxKcal !== undefined && facts.kcal > filters.maxKcal) return false;
    if (filters.minProteinG !== undefined && facts.proteinG < filters.minProteinG) return false;
  }
  return true;
}

/** The words as a case-insensitive pattern of their literal text, or undefined when there are none. */
export function searchPattern(q: string | undefined): string | undefined {
  const words = (q ?? '').trim().replace(/\s+/g, ' ');
  if (words.length < 2) return undefined;
  return words.slice(0, 80).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
