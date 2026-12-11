/**
 * Spec 052: the meal guess through the real API and Mongo, with both providers stubbed. The
 * developer chooses the model; a person's guess needs consent, a real JPEG and today's
 * allowance; each item is matched to the person's own food, then the world catalogue, else kept
 * as the model's estimate; only counts and cost are recorded. The comparison is the developer's.
 */
import type { AiSettingsView, MealGuess, MealGuessAdmin, MealGuessComparisonRow, MealGuessRun, MealGuessStatus } from '@life-portal/shared-types';
import { CONFIG } from '../apps/api/src/config/configuration';
import { MealGuessService, type MealGuesser } from '../apps/api/src/nutrition/meal-guess';
import { startApi, type TestApi } from './harness';

let api: TestApi;
beforeAll(async () => {
  api = await startApi();
  // Both providers count as configured; their calls are stubbed in each test.
  Object.assign(api.app.get(CONFIG), { anthropicApiKey: 'test-key', openaiApiKey: 'test-key' });
});

/** Spec 053: the developer points every tier's photo model at one model. */
async function useModel(owner: { accessToken: string }, model: string) {
  const current = (await api.call<AiSettingsView>(owner, 'GET', '/ai/admin/settings')).body;
  const tiers = Object.fromEntries(Object.entries(current.tiers).map(([tier, row]) => [tier, { ...row, photoModel: model, photoFallbackModel: model }]));
  const saved = await api.call(owner, 'PUT', '/ai/admin/settings', { tiers, providers: current.providers, trialDays: current.trialDays, plusPriceCents: current.plusPriceCents });
  expect(saved.status).toBe(200);
}
afterAll(() => api?.close());

/** A tiny real JPEG (8×8 grey), scaled up in the header to pass the size check. */
function jpeg(width = 640, height = 480): string {
  // SOI, a JFIF APP0, an EXIF APP1 that must be stripped, SOF0 with the size, then EOI.
  const sof = [0xff, 0xc0, 0x00, 0x0b, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, 0x01, 0x01, 0x11, 0x00];
  const exif = [0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00];
  const app0 = [0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00];
  return Buffer.from([0xff, 0xd8, ...app0, ...exif, ...sof, 0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0x00, 0xff, 0xd9]).toString('base64');
}

function stub(service: MealGuessService, provider: 'anthropic' | 'openai', seen: string[] = []) {
  const guesser = service.guesser(provider) as MealGuesser & { available: boolean };
  Object.defineProperty(guesser, 'available', { value: true, configurable: true });
  guesser.guess = async (model, photos) => {
    seen.push(...photos);
    return {
      items: [
        { name: 'Bot oats porridge', searchTerm: 'bot oats', amount: 250, unit: 'g', confidence: 0.8, per100: { energyKcal: 70, proteinMg: 2500, carbMg: 12000, fatMg: 1500 } },
        { name: 'Mystery sauce', searchTerm: 'mystery sauce', amount: 30, unit: 'g', confidence: 0.4, per100: { energyKcal: 200, proteinMg: 1000, carbMg: 10000, fatMg: 17000 } },
        { name: 'Orange juice', searchTerm: 'orange juice', amount: 200, unit: 'ml', confidence: 0.9, per100: { energyKcal: 45, proteinMg: 700, carbMg: 10400, fatMg: 200 } },
      ],
      usage: { inputTokens: 1500, outputTokens: 400, costMicros: model.id === 'gpt-6-luna' ? 235 : 350, ms: 900 },
      ...(model.provider === 'openai' ? { looksEaten: true } : {}),
    };
  };
}

describe('the meal guess', () => {
  it('gives Free 3 photos a month on the tier’s model, matches each item, and counts the person’s month', async () => {
    const owner = await api.account('owner');
    const ana = await api.account('ana');
    api.app.get<{ developerUserId?: string }>(CONFIG).developerUserId = owner.id;
    const service = api.app.get(MealGuessService);
    const seen: string[] = [];
    stub(service, 'anthropic', seen);
    stub(service, 'openai');
    await useModel(owner, 'claude-haiku-5-5');
    // Only the developer sets the AI.
    expect((await api.call(ana, 'GET', '/ai/admin/settings')).status).toBe(403);

    expect((await api.call<MealGuessStatus>(ana, 'GET', '/nutrition/meal-guess')).body).toMatchObject({ enabled: true, tier: 'free', model: 'claude-haiku-5-5', remainingMonth: 3 });

    // Ana's own oats, and orange juice in the world catalogue (measured in ml).
    await api.call(ana, 'POST', '/nutrition/foods', { name: 'Bot oats', unit: 'g', servingSize: 40, entryMode: 'per_100', energyKcal: 380, proteinMg: 13000, fatMg: 7000, carbMg: 60000 });
    await api.db.collection('world_foods').insertOne({ source: 'usda', ref: 'oj-1', name: 'Orange juice, raw', unit: 'ml', energyKcalPer100: 45, proteinMgPer100: 700, carbMgPer100: 10400, fatMgPer100: 200, attribution: 'Source: USDA FoodData Central (public domain).', words: ['orange', 'juice', 'raw'], uses: 0 });

    expect((await api.call(ana, 'POST', '/nutrition/meal-guess', { photo: jpeg(), consent: false })).status).toBe(400);
    expect((await api.call(ana, 'POST', '/nutrition/meal-guess', { photo: Buffer.from('not a photo').toString('base64'), consent: true })).status).toBe(400);

    const guess = await api.call<MealGuess>(ana, 'POST', '/nutrition/meal-guess', { photo: jpeg(), consent: true });
    expect(guess.status).toBe(200);
    expect(guess.body.basis).toContain('estimated by AI');
    // Each model's own "not sure" threshold travels with the answer (Claude 0.5).
    expect(guess.body.unsureBelow).toBe(0.5);
    expect(guess.body.looksEaten).toBeUndefined();
    const [oats, sauce, juice] = guess.body.items;
    expect(oats.match).toMatchObject({ kind: 'own', food: { name: 'Bot oats' } });
    expect(sauce.match).toEqual({ kind: 'estimate' });
    expect(juice.match).toMatchObject({ kind: 'world', result: { name: 'Orange juice (raw)', worldId: expect.any(String) } });
    // The photo reached the provider without its metadata.
    expect(Buffer.from(seen[0], 'base64').includes(Buffer.from('Exif'))).toBe(false);

    await new Promise((resolve) => setTimeout(resolve, 100));
    expect((await api.call<MealGuessStatus>(ana, 'GET', '/nutrition/meal-guess')).body).toMatchObject({ enabled: true, remainingMonth: 2 });
    const admin = (await api.call<MealGuessAdmin>(owner, 'GET', '/nutrition/meal-guess/admin')).body;
    expect(admin.usage).toEqual([{ model: 'claude-haiku-5-5', calls: 1, inputTokens: 1500, outputTokens: 400, costMicros: 350 }]);
    // Nothing about who asked is in the daily totals; the person's month is in their own row.
    expect(JSON.stringify(await api.db.collection('ai_daily').find().toArray())).not.toContain(ana.id);
    expect(await api.db.collection('ai_usage').findOne({ userId: ana.id })).toMatchObject({ tier: 'free', photos: 1, photoCostMicros: 350 });

    // Free's 3 a month, then a clear message with the day they come back.
    await api.call(ana, 'POST', '/nutrition/meal-guess', { photo: jpeg(), consent: true });
    await api.call(ana, 'POST', '/nutrition/meal-guess', { photo: jpeg(), consent: true });
    await new Promise((resolve) => setTimeout(resolve, 100));
    const over = await api.call<{ code: string; message: string }>(ana, 'POST', '/nutrition/meal-guess', { photo: jpeg(), consent: true });
    expect(over.status).toBe(403);
    expect(over.body.code).toBe('AI_MONTH_LIMIT');
    expect((await api.call<MealGuessStatus>(ana, 'GET', '/nutrition/meal-guess')).body).toMatchObject({ enabled: true, remainingMonth: 0, limitMessage: expect.stringContaining('free photos') });

    // The developer puts Ana on Plus (a tester): no monthly or daily limit (LP-336).
    expect((await api.call(ana, 'PUT', `/ai/admin/plus/${ana.id}`, { plus: true })).status).toBe(403);
    expect((await api.call(owner, 'PUT', `/ai/admin/plus/${ana.id}`, { plus: true })).body).toMatchObject({ tier: 'plus', source: 'comp' });
    expect((await api.call<MealGuessStatus>(ana, 'GET', '/nutrition/meal-guess')).body).toMatchObject({ tier: 'plus', remainingMonth: null, remainingToday: null });
    expect((await api.call(ana, 'POST', '/nutrition/meal-guess', { photo: jpeg(), consent: true })).status).toBe(200);
  });

  it('asks questions, and the follow-up after answering is free and asks nothing more (LP-59)', async () => {
    const owner = await api.account('owner');
    const ben = await api.account('ben-q');
    api.app.get<{ developerUserId?: string }>(CONFIG).developerUserId = owner.id;
    const service = api.app.get(MealGuessService);
    const calls: { photos: number; prompt?: string }[] = [];
    const guesser = service.guesser('anthropic') as MealGuesser & { available: boolean };
    Object.defineProperty(guesser, 'available', { value: true, configurable: true });
    guesser.guess = async (_model, photos, prompt) => {
      calls.push({ photos: photos.length, prompt });
      const followUp = !!prompt && prompt.includes('answered your questions');
      return {
        items: [{ name: followUp ? 'Beef and rice burrito' : 'Beef burrito', searchTerm: 'burrito', amount: followUp ? 340 : 300, unit: 'g', confidence: 0.7, per100: { energyKcal: 200, proteinMg: 9000, carbMg: 22000, fatMg: 8000 } }],
        // The model asks even on a follow-up here: the server must drop it.
        questions: [{ text: 'Is there rice inside?', choices: ['Yes', 'No'], wantsPhoto: false }],
        usage: { inputTokens: 1500, outputTokens: 400, costMicros: 350, ms: 900 },
      };
    };
    await useModel(owner, 'claude-haiku-5-5');

    const first = (await api.call<MealGuess>(ben, 'POST', '/nutrition/meal-guess', { photo: jpeg(), consent: true })).body;
    expect(first.questions).toEqual([{ text: 'Is there rice inside?', choices: ['Yes', 'No'], wantsPhoto: false }]);
    await new Promise((resolve) => setTimeout(resolve, 100));
    const left = (await api.call<MealGuessStatus>(ben, 'GET', '/nutrition/meal-guess')).body.remainingMonth;

    const second = await api.call<MealGuess>(ben, 'POST', '/nutrition/meal-guess/answer', {
      photo: jpeg(),
      extraPhoto: jpeg(),
      consent: true,
      earlier: [{ name: 'Beef burrito', amount: 300, unit: 'g' }],
      answers: [{ question: 'Is there rice inside?', answer: 'Yes' }],
    });
    expect(second.status).toBe(200);
    expect(second.body).toMatchObject({ followUp: true, items: [{ name: 'Beef and rice burrito', amount: 340 }] });
    expect(second.body.questions).toBeUndefined();
    expect(calls[1]).toMatchObject({ photos: 2 });
    expect(calls[1].prompt).toContain('A: "Yes"');
    // Free: the photo count did not move.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect((await api.call<MealGuessStatus>(ben, 'GET', '/nutrition/meal-guess')).body.remainingMonth).toBe(left);
    // Nothing to answer, no follow-up; no consent, no call.
    expect((await api.call(ben, 'POST', '/nutrition/meal-guess/answer', { photo: jpeg(), consent: true, earlier: [], answers: [] })).status).toBe(400);
    expect((await api.call(ben, 'POST', '/nutrition/meal-guess/answer', { photo: jpeg(), consent: false, earlier: [], answers: [{ question: 'q', answer: 'a' }] })).status).toBe(400);
  });

  it('runs one photo through several models for the developer, with what each cost', async () => {
    const owner = await api.account('owner');
    const stranger = await api.account('stranger');
    api.app.get<{ developerUserId?: string }>(CONFIG).developerUserId = owner.id;
    const service = api.app.get(MealGuessService);
    stub(service, 'anthropic');
    stub(service, 'openai');
    expect((await api.call(stranger, 'POST', '/nutrition/meal-guess/admin/compare', { photo: jpeg(), models: ['gpt-6-luna'] })).status).toBe(403);
    const rows = (await api.call<MealGuessComparisonRow[]>(owner, 'POST', '/nutrition/meal-guess/admin/compare', { photo: jpeg(), models: ['claude-haiku-5-5', 'gpt-6-luna'] })).body;
    expect(rows.map((row) => [row.model.id, row.usage?.costMicros, row.guess?.items.length])).toEqual([
      ['claude-haiku-5-5', 350, 3],
      ['gpt-6-luna', 235, 3],
    ]);
    // GPT models' scale runs high, so their threshold is higher; an eaten plate is flagged.
    expect(rows[1].guess).toMatchObject({ unsureBelow: 0.8, looksEaten: true });

    // A run in a batch is kept, with its thumbnail and what the photo shows, for the developer only.
    const thumb = `data:image/jpeg;base64,${jpeg(64, 64)}`;
    await api.call(owner, 'POST', '/nutrition/meal-guess/admin/compare', { photo: jpeg(), models: ['claude-haiku-5-5'], batchId: 'batch-1', label: 'Porridge', thumb, expected: ['oats', 'orange juice'] });
    const runs = (await api.call<MealGuessRun[]>(owner, 'GET', '/nutrition/meal-guess/admin/runs')).body;
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ batchId: 'batch-1', label: 'Porridge', thumb, expected: ['oats', 'orange juice'] });
    expect(runs[0].rows[0].usage?.costMicros).toBe(350);
    expect((await api.call(stranger, 'GET', '/nutrition/meal-guess/admin/runs')).status).toBe(403);
    expect((await api.call(owner, 'POST', '/nutrition/meal-guess/admin/compare', { photo: jpeg(), models: ['claude-haiku-5-5'], batchId: 'b', thumb: 'data:text/html;base64,PGgxPg==' })).status).toBe(400);
    expect((await api.call<{ removed: number }>(owner, 'DELETE', '/nutrition/meal-guess/admin/runs/batch-1')).body.removed).toBe(1);
  });

  it('reads a nutrition label exactly (LP-62): what is missing stays empty, and it counts as a photo', async () => {
    const owner = await api.account('owner');
    const lea = await api.account('lea');
    api.app.get<{ developerUserId?: string }>(CONFIG).developerUserId = owner.id;
    await useModel(owner, 'claude-haiku-5-5');
    const guesser = api.app.get(MealGuessService).guesser('anthropic') as MealGuesser & { available: boolean };
    Object.defineProperty(guesser, 'available', { value: true, configurable: true });
    let task = '';
    guesser.ask = async (_model, _photos, asked) => {
      task = asked.name;
      return {
        json: { readable: true, name: 'Oat drink', brand: '', unit: 'ml', energyKcal: 46, proteinG: 1, carbG: 6.6, fatG: 1.5, sugarG: 4, fibreG: -1, satFatG: 0.2, sodiumG: -1, saltG: 0.1, servingSize: -1, note: '' },
        refused: false,
        usage: { inputTokens: 1800, outputTokens: 150, costMicros: 255, ms: 700 },
      };
    };
    expect((await api.call(lea, 'POST', '/nutrition/meal-guess/label?today=2026-12-10', { photo: jpeg(), consent: false })).status).toBe(400);
    const read = await api.call(lea, 'POST', '/nutrition/meal-guess/label?today=2026-12-10', { photo: jpeg(), consent: true });
    expect(read.status).toBe(200);
    expect(task).toBe('nutrition_label');
    expect(read.body).toMatchObject({ readable: true, name: 'Oat drink', unit: 'ml', energyKcalPer100: 46, carbMgPer100: 6600, sodiumMgPer100: 40, model: 'claude-haiku-5-5' });
    expect(read.body).not.toHaveProperty('fibreMgPer100');
    expect(read.body).not.toHaveProperty('brand');
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect((await api.call<MealGuessStatus>(lea, 'GET', '/nutrition/meal-guess?today=2026-12-10')).body.remainingMonth).toBe(2);
  });

  it('reads what is left of a logged meal (LP-60): never more than was logged, and free like a follow-up', async () => {
    const owner = await api.account('owner');
    const max = await api.account('max');
    api.app.get<{ developerUserId?: string }>(CONFIG).developerUserId = owner.id;
    await useModel(owner, 'claude-haiku-5-5');
    const guesser = api.app.get(MealGuessService).guesser('anthropic') as MealGuesser & { available: boolean };
    Object.defineProperty(guesser, 'available', { value: true, configurable: true });
    let prompt = '';
    guesser.ask = async (_model, _photos, task) => {
      prompt = task.prompt;
      return { json: { items: [{ index: 0, left: 60 }, { index: 1, left: 999 }], note: '' }, refused: false, usage: { inputTokens: 1600, outputTokens: 60, costMicros: 190, ms: 600 } };
    };
    const items = [{ name: 'Rice', amount: 200, unit: 'g' }, { name: 'Chicken', amount: 120, unit: 'g' }, { name: 'Sauce', amount: 30, unit: 'g' }];
    expect((await api.call(max, 'POST', '/nutrition/meal-guess/leftovers?today=2026-12-11', { photo: jpeg(), consent: true, items: [] })).status).toBe(400);
    const read = await api.call(max, 'POST', '/nutrition/meal-guess/leftovers?today=2026-12-11', { photo: jpeg(), consent: true, items });
    expect(read.status).toBe(200);
    expect(read.body).toEqual({ left: [60, 120, 0], model: 'claude-haiku-5-5' });
    expect(prompt).toContain('1: "Chicken", 120 g');
    await new Promise((resolve) => setTimeout(resolve, 150));
    // Not a photo: Free's three photos are all still there.
    expect((await api.call<MealGuessStatus>(max, 'GET', '/nutrition/meal-guess?today=2026-12-11')).body.remainingMonth).toBe(3);
  });

  it('chooses the person’s own food and counts servings; their own words find it in a follow-up (LP-76)', async () => {
    const owner = await api.account('owner');
    const nia = await api.account('nia');
    api.app.get<{ developerUserId?: string }>(CONFIG).developerUserId = owner.id;
    await useModel(owner, 'claude-haiku-5-5');
    const khinkali = (await api.call<{ id: string }>(nia, 'POST', '/nutrition/foods', { name: 'Khinkali (Georgian dumplings)', unit: 'g', servingSize: 80, servingLabel: '1 piece', entryMode: 'per_100', energyKcal: 175, proteinMg: 8000, fatMg: 6000, carbMg: 22000 })).body.id;
    await api.db.collection('world_foods').insertOne({ source: 'usda', ref: 'lp76-badrijani', name: 'Badrijani nigvzit', unit: 'g', servingSize: 60, energyKcalPer100: 210, proteinMgPer100: 4000, attribution: 'test', words: ['badrijani', 'nigvzit'], uses: 0 });
    const world = await api.db.collection('world_foods').findOne({ ref: 'lp76-badrijani' });

    const guesser = api.app.get(MealGuessService).guesser('anthropic') as MealGuesser & { available: boolean };
    Object.defineProperty(guesser, 'available', { value: true, configurable: true });
    const prompts: string[] = [];
    const dumplings = { name: 'Dumplings', searchTerm: 'dumplings', amount: 350, unit: 'g' as const, confidence: 0.6, per100: { energyKcal: 220, proteinMg: 9000, carbMg: 25000, fatMg: 9000 }, otherTerm: 'khinkali' };
    guesser.guess = async (_model, _photos, prompt) => {
      prompts.push(prompt ?? '');
      const answer = prompts.length === 1
        ? { items: [{ ...dumplings, myFood: `own:${khinkali}` }] }
        : prompts.length === 2
          ? { items: [{ ...dumplings, myFood: `own:${khinkali}`, servings: 8 }, { ...dumplings, name: 'Aubergine rolls', myFood: `world:${String(world!._id)}`, servings: 2 }] }
          : { items: [{ ...dumplings, name: 'Aubergine rolls', myFood: `world:${String(world!._id)}`, servings: 2 }] };
      return { ...answer, usage: { inputTokens: 1800, outputTokens: 200, costMicros: 280, ms: 700 } };
    };

    // The first guess lists the person's foods; the model chose theirs without counting: its grams stay.
    const first = (await api.call<MealGuess>(nia, 'POST', '/nutrition/meal-guess?today=2026-12-12', { photo: jpeg(), consent: true })).body;
    expect(prompts[0]).toContain(`own:${khinkali} | Khinkali (Georgian dumplings) | 1 serving = 80 g (1 piece) | 175 kcal per 100 g`);
    expect(first.items[0]).toMatchObject({ amount: 350, match: { kind: 'own', food: { id: khinkali } } });

    // "No, it's my khinkali, 8 not 7, and badrijani": their words are searched, no AI involved.
    const answered = (await api.call<MealGuess>(nia, 'POST', '/nutrition/meal-guess/answer?today=2026-12-12', {
      photo: jpeg(), consent: true, earlier: [{ name: 'Dumplings', amount: 350, unit: 'g' }],
      answers: [{ question: 'How many are there?', answer: 'no this is khinkali from my db and it is 8 not 7' }],
    })).body;
    expect(prompts[1].indexOf(`own:${khinkali}`)).toBeGreaterThan(prompts[1].indexOf("The person's own foods:"));
    expect(answered.items[0]).toMatchObject({ amount: 640, unit: 'g', match: { kind: 'own', food: { id: khinkali } } });
    // A ref the server did not offer is not taken: back to the model's own grams and names.
    expect(answered.items[1]).toMatchObject({ amount: 350 });
    expect(answered.items[1].match.kind).not.toBe('world');

    // A word naming none of their foods searches the catalogue instead, and that ref counts.
    const rolls = await api.call<MealGuess>(nia, 'POST', '/nutrition/meal-guess/answer?today=2026-12-12', {
      photo: jpeg(), consent: true, earlier: [{ name: 'Rolls', amount: 100, unit: 'g' }],
      answers: [{ question: 'What is this?', answer: 'it is badrijani with walnuts' }],
    });
    expect(prompts[2]).toContain(`world:${String(world!._id)} | Badrijani nigvzit | 1 serving = 60 g`);
    expect(rolls.body.items[0]).toMatchObject({ amount: 120, match: { kind: 'world' } });
  });

  it('keeps a variant as the AI’s own estimate, even when a plain food of that name exists (LP-77)', async () => {
    const owner = await api.account('owner');
    const oto = await api.account('oto');
    api.app.get<{ developerUserId?: string }>(CONFIG).developerUserId = owner.id;
    await useModel(owner, 'claude-haiku-5-5');
    const plain = (await api.call<{ id: string }>(oto, 'POST', '/nutrition/foods', { name: 'Khinkali', unit: 'g', servingSize: 80, entryMode: 'per_100', energyKcal: 175, proteinMg: 8000, fatMg: 6000, carbMg: 22000 })).body.id;
    const guesser = api.app.get(MealGuessService).guesser('anthropic') as MealGuesser & { available: boolean };
    Object.defineProperty(guesser, 'available', { value: true, configurable: true });
    const fried = {
      name: 'Deep-fried khinkali', searchTerm: 'khinkali', amount: 640, unit: 'g' as const, confidence: 0.6,
      per100: { energyKcal: 265, proteinMg: 8000, carbMg: 24000, fatMg: 15000 }, otherTerm: 'khinkali',
      why: 'Your Khinkali (175 kcal) plus absorbed frying oil',
    };
    guesser.guess = async () => ({ items: [{ ...fried, estimateOnly: true as const }, { ...fried, name: 'Khinkali' }], usage: { inputTokens: 1800, outputTokens: 200, costMicros: 280, ms: 700 } });
    const answered = (await api.call<MealGuess>(oto, 'POST', '/nutrition/meal-guess/answer?today=2026-12-13', {
      photo: jpeg(), consent: true, earlier: [{ name: 'Khinkali', amount: 640, unit: 'g' }],
      answers: [{ question: 'Is this your Khinkali?', answer: 'it is khinkali but deep fried' }],
    })).body;
    expect(answered.items[0]).toMatchObject({ estimateOnly: true, why: 'Your Khinkali (175 kcal) plus absorbed frying oil', per100: { energyKcal: 265 }, match: { kind: 'estimate' } });
    // Without the flag, the same names still match the plain food, as before.
    expect(answered.items[1].match).toMatchObject({ kind: 'own', food: { id: plain } });
  });
});

