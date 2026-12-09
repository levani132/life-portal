/**
 * LP-306: the AI coach changes what the person could change by hand (their foods, a logged meal,
 * their profile), through the real API and Mongo with a scripted model. Nothing changes until the
 * person taps Save; a corrected food re-logs that day's meals only when the card says so.
 */
import type { AiChatMessage, AiChatSendResult, AiChatView, AiEntryEditCard, AiFoodEditCard, AiProfileCard, Food, MealEntry, NutritionProfile } from '@life-portal/shared-types';
import { CONFIG } from '../apps/api/src/config/configuration';
import { AiChatService } from '../apps/api/src/ai/ai-chat';
import type { ChatProvider } from '../apps/api/src/ai/chat-providers';
import { startApi, type Account, type TestApi } from './harness';

let api: TestApi;
let script: (execute: (name: string, input: unknown) => Promise<string>) => Promise<string>;

beforeAll(async () => {
  api = await startApi();
  Object.assign(api.app.get(CONFIG), { anthropicApiKey: 'test-key', openaiApiKey: 'test-key' });
  for (const name of ['anthropic', 'openai'] as const) {
    const provider = api.app.get(AiChatService).provider(name) as ChatProvider & { available: boolean };
    Object.defineProperty(provider, 'available', { value: true, configurable: true });
    provider.turn = async (_model, _turn, execute) => ({ text: await script(execute), usage: { inputTokens: 2000, outputTokens: 100, costMicros: 250 } });
  }
});
afterAll(() => api?.close());

const today = () => new Date().toISOString().slice(0, 10);
const send = async (who: Account, text: string) => (await api.call<AiChatSendResult>(who, 'POST', `/ai/chat/messages?today=${today()}`, { text })).body;
const entries = async (who: Account) => (await api.call<MealEntry[]>(who, 'GET', `/nutrition/entries?day=${today()}`)).body;
const food = async (who: Account, id: string) => (await api.call<Food[]>(who, 'GET', '/nutrition/foods?includeArchived=true')).body.find((each) => each.id === id)!;
const save = (who: Account, message: string, card: string) => api.call<AiChatMessage>(who, 'POST', `/ai/chat/messages/${message}/cards/${card}/log`);

it('adds fibre to a food and corrects today\'s meals of it, corrects a meal and the profile, only on Save', async () => {
  const ana = await api.account('edits-ana');
  const other = await api.account('edits-other');
  const view = (await api.call<AiChatView>(ana, 'GET', `/ai/chat?today=${today()}`)).body;
  await api.call(ana, 'POST', '/ai/chat/consent', { provider: view.provider });

  const groats = (await api.call<{ id: string }>(ana, 'POST', '/nutrition/foods', { name: 'Edit groats', unit: 'g', servingSize: 200, entryMode: 'per_100', energyKcal: 92, proteinMg: 3_400, fatMg: 600, carbMg: 19_900 })).body.id;
  const kebab = (await api.call<{ id: string }>(ana, 'POST', '/nutrition/foods', { name: 'Edit kebab', unit: 'g', servingSize: 300, entryMode: 'per_serving', energyKcal: 600, proteinMg: 60_000, fatMg: 30_000, carbMg: 6_000 })).body.id;
  const theirs = (await api.call<{ id: string }>(other, 'POST', '/nutrition/foods', { name: 'Not hers', unit: 'g', servingSize: 100, energyKcal: 100, proteinMg: 1_000, fatMg: 1_000, carbMg: 1_000 })).body.id;
  const lunch = (await api.call<MealEntry>(ana, 'POST', '/nutrition/entries', { day: today(), slot: 'lunch', foodId: groats, amount: 225, note: 'with butter' })).body;
  const dinner = (await api.call<MealEntry>(ana, 'POST', '/nutrition/entries', { day: today(), slot: 'dinner', foodId: kebab, amount: 300 })).body;

  const seen: string[] = [];
  script = async (execute) => {
    seen.push(await execute('get_day', { day: today() }));
    seen.push(await execute('get_food', { ref: `own:${groats}`, day: today() }));
    seen.push(await execute('propose_food_change', { ref: `own:${theirs}`, fibreG: 1 }));
    seen.push(await execute('propose_food_change', { ref: `own:${groats}`, fibreG: 2.7, relogDay: today() }));
    seen.push(await execute('propose_food_change', { ref: `own:${kebab}`, fibreG: 0.5, saltG: 1 }));
    return 'Two cards are ready.';
  };
  const first = (await send(ana, 'Help me track fibre: update today\'s foods')).messages[1];

  expect(seen[0]).toContain(`entry:${lunch.id} Edit groats 225 g`);
  expect(seen[0]).toContain(`fibre unknown; food own:${groats}`);
  expect(seen[1]).toContain('fibre unknown');
  expect(seen[1]).toContain(`entry:${lunch.id} lunch 225 g`);
  expect(seen[2]).toMatch(/No card was made: that is not one of their foods/);
  expect(seen[3]).toMatch(/A card is shown .*fibre unknown → 2\.7 g.*1 meal\(s\)/);

  const [groatsCard, kebabCard] = first.cards as AiFoodEditCard[];
  expect(groatsCard.relog).toEqual({ day: today(), entryIds: [lunch.id] });
  expect(kebabCard.changes).toEqual({ fibreMg: 500, sodiumMg: 400 });
  // Nothing changed before Save.
  expect((await food(ana, groats)).fibreMgPer100).toBeUndefined();
  expect((await entries(ana)).map((entry) => entry.id).sort()).toEqual([lunch.id, dinner.id].sort());

  // Someone else cannot save her card.
  expect((await save(other, first.id, groatsCard.id)).status).toBe(404);

  expect((await save(ana, first.id, groatsCard.id)).status).toBe(200);
  expect((await food(ana, groats)).fibreMgPer100).toBe(2_700);
  const after = await entries(ana);
  const relogged = after.find((entry) => entry.foodId === groats)!;
  expect(after).toHaveLength(2);
  expect(relogged.id).not.toBe(lunch.id);
  expect(relogged).toMatchObject({ slot: 'lunch', amount: 225, note: 'with butter' });
  expect(relogged.facts.fibreMgPer100).toBe(2_700);
  // Saving twice changes nothing more.
  await save(ana, first.id, groatsCard.id);
  expect(await entries(ana)).toHaveLength(2);

  // A per-serving food stores the same per-100 numbers; its logged meal keeps the old ones.
  await save(ana, first.id, kebabCard.id);
  expect(await food(ana, kebab)).toMatchObject({ fibreMgPer100: 500, sodiumMgPer100: 400, energyKcalPer100: 200 });
  expect((await entries(ana)).find((entry) => entry.id === dinner.id)!.facts.fibreMgPer100).toBeUndefined();

  // A meal corrected, another deleted, and the profile: each only on Save.
  script = async (execute) => {
    seen.push(await execute('propose_meal_change', { entry: `entry:${dinner.id}`, amount: 250, slot: 'lunch' }));
    seen.push(await execute('propose_meal_change', { entry: `entry:${relogged.id}`, remove: true }));
    seen.push(await execute('propose_profile', { heightCm: 171, goal: 'recomp' }));
    return 'Three cards are ready.';
  };
  const second = (await send(ana, 'The kebab was 250 g at lunch, drop the groats, and I am 171 cm and want to recomp')).messages[1];
  const [mealCard, removeCard, profileCard] = second.cards as [AiEntryEditCard, AiEntryEditCard, AiProfileCard];
  expect(mealCard.changes).toEqual({ amount: 250, slot: 'lunch' });
  expect(removeCard.remove).toBe(true);
  expect(profileCard.changes).toEqual({ heightCm: 171, goal: 'recomp' });
  expect((await entries(ana))).toHaveLength(2);

  await save(ana, second.id, mealCard.id);
  await save(ana, second.id, removeCard.id);
  await save(ana, second.id, profileCard.id);
  const final = await entries(ana);
  expect(final).toHaveLength(1);
  expect(final[0]).toMatchObject({ id: dinner.id, amount: 250, slot: 'lunch' });
  expect((await api.call<{ profile: NutritionProfile }>(ana, 'GET', '/nutrition/profile')).body.profile).toMatchObject({ heightCm: 171, goal: 'recomp' });

  // The coach reads its cards back with their outcome.
  script = async () => 'ok';
  const history = (await api.call<AiChatView>(ana, 'GET', `/ai/chat?today=${today()}`)).body;
  expect(history.messages.flatMap((message) => message.cards ?? []).filter((card) => card.status === 'logged')).toHaveLength(5);
});
