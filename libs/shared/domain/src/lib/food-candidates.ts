/**
 * LP-76: the person's own foods the meal guess may choose from. No AI and no parsing: a sentence
 * is reduced to its meaningful words, and foods whose names share a word with it are ranked first.
 * The model, which understands the sentence, picks among the candidates; a wrong candidate costs a
 * line it ignores.
 */

/** Short common words and filler that never name a food (English; other languages pass through). */
const STOP_WORDS = new Set(
  (
    'a an and are as at be but by can could did do does for from had has have he her his how i if in into is it its just ' +
    'like me more my no not of on one or our out over please she so some than that the their them then there these they ' +
    'this those to too two under up us very was we were what when where which while who why will with would yes you your ' +
    'db database app food foods meal photo picture actually also about all only really think maybe sure ate eat eaten had'
  ).split(' '),
);

/** The words of a sentence that could name a food: lower case, accents off, no numbers, no filler. */
export function meaningfulWords(text: string): string[] {
  const words = text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length >= 3 && !/^\d+$/.test(word) && !STOP_WORDS.has(word));
  return [...new Set(words)].slice(0, 30);
}

/** Whether two words differ by at most one letter (added, removed or changed). */
export function oneEditApart(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i += 1;
      j += 1;
      continue;
    }
    edits += 1;
    if (edits > 1) return false;
    if (a.length > b.length) i += 1;
    else if (b.length > a.length) j += 1;
    else {
      i += 1;
      j += 1;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/** A typed word matches a word of a food's name by its start ("khinkal") or one letter off ("hinkali"). */
function wordMatches(typed: string, nameWord: string): boolean {
  if (nameWord.startsWith(typed) || (typed.length >= 4 && typed.startsWith(nameWord) && nameWord.length >= 4)) return true;
  return typed.length >= 5 && nameWord.length >= 5 && oneEditApart(typed, nameWord);
}

export interface CandidateFood {
  id: string;
  name: string;
  brand?: string;
  useCount: number;
}

/**
 * The foods sharing words with `words`, best first: more matched words first, then the food the
 * person logs most. Foods matching nothing are left out.
 */
export function rankFoodsByWords<T extends CandidateFood>(foods: T[], words: string[], limit: number): T[] {
  if (!words.length) return [];
  return foods
    .map((food) => {
      const nameWords = meaningfulWords(`${food.name} ${food.brand ?? ''}`);
      const score = words.filter((typed) => nameWords.some((word) => wordMatches(typed, word))).length;
      return { food, score };
    })
    .filter((each) => each.score > 0)
    .sort((a, b) => b.score - a.score || b.food.useCount - a.food.useCount)
    .slice(0, limit)
    .map((each) => each.food);
}

/** How a candidate is shown to the model: one short line with its ref and serving. */
export function candidateLine(food: { ref: string; name: string; brand?: string; unit: 'g' | 'ml'; servingSize: number; servingLabel?: string; energyKcalPer100?: number }): string {
  const clean = (text: string) => text.replace(/[\s|]+/g, ' ').trim().slice(0, 80);
  return [
    food.ref,
    `${clean(food.name)}${food.brand ? ` (${clean(food.brand)})` : ''}`,
    `1 serving = ${food.servingSize} ${food.unit}${food.servingLabel ? ` (${clean(food.servingLabel)})` : ''}`,
    ...(food.energyKcalPer100 != null ? [`${food.energyKcalPer100} kcal per 100 ${food.unit}`] : []),
  ].join(' | ');
}
