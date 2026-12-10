/**
 * LP-320: the meal guess's world-catalogue fallback takes a hit only when its energy is near the
 * model's own estimate (butter is not apple butter), through the real API and Mongo, model stubbed.
 */
import type { AiSettingsView, MealGuess } from '@life-portal/shared-types';
import { CONFIG } from '../apps/api/src/config/configuration';
import { MealGuessService, type MealGuesser } from '../apps/api/src/nutrition/meal-guess';
import { startApi, type TestApi } from './harness';

let api: TestApi;
beforeAll(async () => {
  api = await startApi();
  Object.assign(api.app.get(CONFIG), { anthropicApiKey: 'test-key', openaiApiKey: 'test-key' });
});
afterAll(() => api?.close());

function jpeg(width = 640, height = 480): string {
  const sof = [0xff, 0xc0, 0x00, 0x0b, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, 0x01, 0x01, 0x11, 0x00];
  const app0 = [0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00];
  return Buffer.from([0xff, 0xd8, ...app0, ...sof, 0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0x00, 0xff, 0xd9]).toString('base64');
}

const world = (ref: string, name: string, kcal: number, [protein, carb, fat]: number[]) => ({ source: 'usda', ref, name, unit: 'g', energyKcalPer100: kcal, proteinMgPer100: protein * 1000, carbMgPer100: carb * 1000, fatMgPer100: fat * 1000, attribution: 'test', words: name.toLowerCase().replace(/[^a-z ]/g, ' ').split(/\s+/).filter(Boolean), uses: 0 });
const item = (name: string, searchTerm: string, kcal: number) => ({ name, searchTerm, amount: 100, unit: 'g' as const, confidence: 0.8, per100: { energyKcal: kcal, proteinMg: 1000, carbMg: 10000, fatMg: 1000 } });

it('LP-320: a far catalogue hit is skipped for a near one, or the estimate is kept; a near one still matches', async () => {
  const owner = await api.account('owner320');
  const ana = await api.account('ana320');
  api.app.get<{ developerUserId?: string }>(CONFIG).developerUserId = owner.id;
  const current = (await api.call<AiSettingsView>(owner, 'GET', '/ai/admin/settings')).body;
  const tiers = Object.fromEntries(Object.entries(current.tiers).map(([tier, row]) => [tier, { ...row, photoModel: 'claude-haiku-5-5', photoFallbackModel: 'claude-haiku-5-5' }]));
  expect((await api.call(owner, 'PUT', '/ai/admin/settings', { tiers, providers: current.providers, trialDays: current.trialDays, plusPriceCents: current.plusPriceCents })).status).toBe(200);
  await api.db.collection('world_foods').insertMany([
    // Ranked first for "butter": the far hit the fallback must skip.
    { ...world('lp320-1', 'Butter, apple', 173, [0.4, 43, 0.3]), checked: true, uses: 500 },
    world('lp320-2', 'Butter, salted', 717, [0.9, 0.1, 81]),
    world('lp320-3', 'Pear butter, spread', 180, [0.4, 45, 0.2]),
    world('lp320-4', 'Sweet potatoes, french fried', 209, [2, 28, 10]),
    world('lp320-5', 'Rice, white, cooked', 130, [2.7, 28, 0.3]),
  ]);
  for (const provider of ['anthropic', 'openai'] as const) {
    const guesser = api.app.get(MealGuessService).guesser(provider) as MealGuesser & { available: boolean };
    Object.defineProperty(guesser, 'available', { value: true, configurable: true });
    guesser.guess = async () => ({
      items: [item('Butter', 'butter', 717), item('Pear butter', 'pear butter', 717), item('Fried potatoes', 'fried potatoes', 150), item('Rice', 'rice cooked', 140)],
      usage: { inputTokens: 1500, outputTokens: 400, costMicros: 350, ms: 900 },
    });
  }
  const guess = await api.call<MealGuess>(ana, 'POST', '/nutrition/meal-guess', { photo: jpeg(), consent: true });
  expect(guess.status).toBe(200);
  const [butter, onlyApple, potatoes, rice] = guess.body.items;
  expect(butter.match).toMatchObject({ kind: 'world', result: { energyKcalPer100: 717 } });
  expect(onlyApple.match).toEqual({ kind: 'estimate' });
  expect(onlyApple.per100.energyKcal).toBe(717);
  expect(potatoes.match).toEqual({ kind: 'estimate' });
  expect(rice.match).toMatchObject({ kind: 'world', result: { energyKcalPer100: 130 } });
});
