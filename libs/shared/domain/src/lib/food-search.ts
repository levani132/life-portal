/**
 * LP-261: what a food search finds and in which order, the same for the catalogue and for Open
 * Food Facts' live answers. Pure: no database, no clock.
 *
 * Every typed word must match the start of a word of the name or brand, in any order, where a
 * word may be any of its synonyms ("puree" finds "mashed potatoes"). Generic foods come before
 * products, then what people add most, then names that say what was typed. Numbers that cannot be
 * right (calories far from what the protein, carbs and fat give) are left out, and the same food
 * twice is shown once.
 */

/** Lower-cased words, accents dropped, punctuation as spaces. */
export function foodWords(...parts: (string | undefined)[]): string[] {
  const text = parts
    .filter(Boolean)
    .join(' ')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ');
  return [...new Set(text.split(' ').filter((word) => word.length > 0))];
}

/**
 * Words that name the same food. Each group is searched as one: typing any finds all. British and
 * American names, a few French/Italian words common on packets, and how people say it.
 */
export const FOOD_SYNONYMS: readonly (readonly string[])[] = [
  ['puree', 'mashed', 'mash'],
  ['yoghurt', 'yogurt', 'yoghourt'],
  ['courgette', 'zucchini'],
  ['aubergine', 'eggplant'],
  ['mince', 'minced', 'ground'],
  ['porridge', 'oatmeal'],
  ['prawn', 'shrimp'],
  ['coriander', 'cilantro'],
  ['chickpea', 'garbanzo'],
  ['fries', 'chips'],
  ['crisps', 'chips'],
  ['rocket', 'arugula'],
  ['biscuit', 'cookie'],
  ['sweetcorn', 'corn'],
  ['capsicum', 'pepper'],
  ['spring onion', 'scallion'],
  ['beetroot', 'beet'],
  ['jam', 'jelly'],
  ['oats', 'oat', 'oatmeal'],
];

/** Each typed word with its alternatives (its synonyms, multi-word ones split into words). */
export function queryTerms(query: string): string[][] {
  return foodWords(query).map((word) => {
    const groups = FOOD_SYNONYMS.filter((each) => each.includes(word));
    return [...new Set([word, ...groups.flatMap((group) => group.flatMap((entry) => entry.split(' ')))])];
  });
}

/** Whether every term has an alternative that starts a word of the text. */
export function matchesAll(terms: string[][], words: string[]): boolean {
  return terms.every((alternatives) => alternatives.some((alt) => words.some((word) => word.startsWith(alt))));
}

/**
 * A brand as people write it. Open Food Facts sometimes hands back its own tags ("xx:galicia",
 * "en:maggi") or several brands in one string; the first one, title-cased when it came in lower
 * case, is the brand.
 */
export function cleanBrand(brand: string | undefined): string | undefined {
  let first = (brand ?? '').split(',')[0]?.trim() ?? '';
  first = first.replace(/^[a-z]{2,3}:/i, '').replace(/[-_]+/g, ' ').trim();
  if (!first || /^(unknown|generic|none|n\/a|sans marque|no brand)$/i.test(first)) return undefined;
  if (first === first.toLowerCase()) first = first.replace(/(^|\s)\p{L}/gu, (letter) => letter.toUpperCase());
  return first.slice(0, 200);
}

export interface Per100Numbers {
  energyKcalPer100?: number;
  proteinMgPer100?: number;
  carbMgPer100?: number;
  fatMgPer100?: number;
}

/**
 * Whether the calories cannot be right for the protein, carbs and fat given (4, 4 and 9 kcal a
 * gram, with room for fibre, alcohol and rounding), or are more than any food has (900 a 100 g,
 * pure fat). Unknown when a macro is missing: then nothing is said. Looser than
 * `macroEnergyMismatch()` (the form's warning to the person typing): this one hides a result.
 */
export function kcalLooksWrong(food: Per100Numbers): boolean {
  const kcal = food.energyKcalPer100;
  if (kcal == null) return false;
  if (kcal > 950 || kcal < 0) return true;
  const { proteinMgPer100: p, carbMgPer100: c, fatMgPer100: f } = food;
  if (p == null || c == null || f == null) return false;
  if (p + c + f > 105_000) return true;
  const expected = (4 * p + 4 * c + 9 * f) / 1000;
  return Math.abs(kcal - expected) > Math.max(60, 0.35 * Math.max(kcal, expected));
}

/** What the order needs to know about one result. */
export interface RankedFood extends Per100Numbers {
  name: string;
  brand?: string;
  /** A basic food (USDA) or one the developer checked: shown first and marked as checked. */
  generic?: boolean;
  /** How many people have added it. */
  uses?: number;
  hasPhoto?: boolean;
}

function score(terms: string[][], food: RankedFood): number {
  const name = foodWords(food.name);
  let points = 0;
  if (food.generic) points += 1000;
  // The food itself, not something it goes into: "Bananas (raw)" before "Snacks (banana chips)".
  // The head is what comes before the first comma or bracket, as basic foods are named.
  if (matchesAll(terms, foodWords(food.name.split(/[,(]/)[0]))) points += 250;
  // Every word found in the name itself, not only in the brand.
  if (matchesAll(terms, name)) points += 300;
  // A typed word exactly, not only as the start of a longer one.
  points += 40 * terms.filter((alts) => alts.some((alt) => name.includes(alt) || name.includes(`${alt}s`))).length;
  // The name says little else: "Mashed potatoes" before "Ribs and potato purée with gravy".
  points -= 6 * Math.max(0, name.length - terms.length);
  points += Math.min(200, 60 * Math.log2(1 + (food.uses ?? 0)));
  if (food.hasPhoto) points += 50;
  if (food.brand) points += 10;
  return points;
}

/**
 * The results to show, best first: only those matching every word, without numbers that cannot
 * be right, each food once (same name, brand and calories).
 */
export function rankFoods<T extends RankedFood>(query: string, foods: T[]): T[] {
  const terms = queryTerms(query);
  if (terms.length === 0) return [];
  const seen = new Set<string>();
  return foods
    .filter((food) => matchesAll(terms, foodWords(food.name, food.brand)) && !kcalLooksWrong(food))
    .map((food, index) => ({ food, index, points: score(terms, food) }))
    .sort((a, b) => b.points - a.points || a.index - b.index)
    .map(({ food }) => food)
    .filter((food) => {
      const key = `${foodWords(food.name).join(' ')}|${foodWords(food.brand).join(' ')}|${food.energyKcalPer100 ?? ''}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

/** How a USDA food is cooked, said before the food: "Potatoes, mashed" is "Mashed potatoes". */
const SAID_FIRST = new Set([
  'mashed', 'boiled', 'fried', 'baked', 'roasted', 'steamed', 'grilled', 'broiled', 'scrambled', 'poached',
  'canned', 'dried', 'frozen', 'ground', 'smoked', 'stewed', 'braised', 'pickled', 'toasted', 'sliced', 'whole',
]);

/**
 * A USDA description as a person would say it: "Potatoes, mashed, home-prepared, whole milk
 * added" → "Mashed potatoes (home-prepared, whole milk added)", "Banana, raw" → "Banana (raw)".
 * Names without commas, or in capitals, stay as they are apart from case.
 */
export function friendlyFoodName(name: string): string {
  const parts = name.split(/,\s*/).map((part) => part.trim()).filter(Boolean);
  if (parts.length < 2) return name;
  const [first, second, ...rest] = parts;
  const lead = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
  if (SAID_FIRST.has(second.toLowerCase())) {
    const base = `${lead(second.toLowerCase())} ${first.toLowerCase()}`;
    return rest.length ? `${base} (${rest.join(', ').toLowerCase()})` : base;
  }
  return `${lead(first)} (${[second, ...rest].join(', ').toLowerCase()})`;
}
