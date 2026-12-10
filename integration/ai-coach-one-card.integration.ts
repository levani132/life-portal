/**
 * LP-318: when the coach proposes changes to the same plan more than once in one turn, the answer
 * carries one card for it (the newest), through the real API and Mongo with a scripted model.
 */
import { randomUUID } from 'node:crypto';
import type { AiChatMessage, AiChatSendResult, AiChatView, AiMealPlanCard, AiTrainingPlanCard, PlanDetail, PlanList } from '@life-portal/shared-types';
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
async function consented(name: string) {
  const who = await api.account(name);
  const view = (await api.call<AiChatView>(who, 'GET', `/ai/chat?today=${today()}`)).body;
  await api.call(who, 'POST', '/ai/chat/consent', { provider: view.provider });
  return who;
}

it('LP-318: three proposals to change one training plan in a turn make one card, the newest; a new plan still gets its own', async () => {
  const ana = await consented('one-card');
  const make = async (name: string) => (await api.call<{ id: string }>(ana, 'POST', '/training/exercises', { name, primaryMuscles: ['chest'], equipmentType: 'barbell', measure: 'weight_reps' })).body.id;
  const [plank, raises, squat] = [await make('One plank'), await make('One knee raises'), await make('One squat')];
  const target = [{ type: 'working', reps: 10 }];
  const plan = (await api.call<PlanDetail>(ana, 'POST', '/training/plans', { requestId: randomUUID(), name: 'Full body', workouts: [{ name: 'Workout A', exercises: [{ exerciseId: squat, targets: target }, { exerciseId: plank, targets: target }] }] })).body;
  const a = plan.workouts[0];
  const change = (reps: number) => ({
    replacePlanId: plan.id,
    changes: `Workout A: plank → hanging knee raises (${reps})`,
    name: 'Full body',
    description: '',
    workouts: [{ id: a.id, name: 'Workout A', exercises: [{ ref: `ex:${squat}`, sets: 3, reps: 10, repsMax: 0, seconds: 0, weightKg: 0, restSeconds: 90, note: '' }, { ref: `ex:${raises}`, sets: 3, reps, repsMax: 0, seconds: 0, weightKg: 0, restSeconds: 60, note: '' }] }],
  });
  const seen: string[] = [];
  script = async (execute) => {
    for (const reps of [10, 11, 12]) seen.push(await execute('propose_workout_plan', change(reps)));
    seen.push(await execute('propose_workout_plan', { name: 'Brand new', description: '', workouts: [{ name: 'Day 1', exercises: [{ ref: `ex:${squat}`, sets: 3, reps: 5, repsMax: 0, seconds: 0, weightKg: 0, restSeconds: 120, note: '' }] }] }));
    return 'Here.';
  };
  const reply = (await send(ana, 'In my saved Full body plan, swap the plank in Workout A for hanging knee raises')).messages[1];
  expect(seen.slice(0, 3).every((text) => text.includes('changes to their plan "Full body"'))).toBe(true);
  const cards = reply.cards as AiTrainingPlanCard[];
  expect(cards).toHaveLength(2);
  expect(cards.filter((card) => card.replaces?.id === plan.id)).toHaveLength(1);
  const changed = cards.find((card) => card.replaces?.id === plan.id)!;
  expect(changed.changes).toContain('(12)');
  expect(cards.find((card) => !card.replaces)?.plan.name).toBe('Brand new');

  const saved = (await api.call<AiChatMessage>(ana, 'POST', `/ai/chat/messages/${reply.id}/cards/${changed.id}/log`)).body;
  expect(saved.cards!.filter((card) => card.status === 'proposed').map((card) => (card as AiTrainingPlanCard).plan.name)).toEqual(['Brand new']);
  const after = (await api.call<PlanDetail>(ana, 'GET', `/training/plans/${plan.id}`)).body;
  expect(after.workouts[0].exercises.map((row) => row.exerciseId)).toEqual([squat, raises]);
  expect((await api.call<PlanList>(ana, 'GET', '/training/plans')).body.own.filter((each) => each.name === 'Full body')).toHaveLength(1);
});

it('LP-318: two proposals to change one meal plan in a turn make one card', async () => {
  const ana = await consented('one-meal-card');
  const food = async (name: string) => (await api.call<{ id: string }>(ana, 'POST', '/nutrition/foods', { name, unit: 'g', servingSize: 100, entryMode: 'per_100', energyKcal: 200, proteinMg: 10_000, fatMg: 5_000, carbMg: 20_000 })).body.id;
  const [rice, eggs] = [await food('One rice'), await food('One eggs')];
  const made = (await api.call<{ id: string; days: { id: string }[] }>(ana, 'POST', '/nutrition/meal-plans', { name: 'Cut', days: [{ name: 'Day 1', entries: [{ slot: 'lunch', foodId: rice, amount: 150 }] }] })).body;
  const change = (amount: number) => ({ replaceMealPlanId: made.id, changes: `Lunch: rice → eggs ${amount}`, name: 'Cut', description: '', days: [{ id: made.days[0].id, name: 'Day 1', meals: [{ slot: 'lunch', ref: `own:${eggs}`, amount }] }] });
  script = async (execute) => {
    await execute('propose_meal_plan', change(100));
    await execute('propose_meal_plan', change(120));
    return 'Here.';
  };
  const reply = (await send(ana, 'In my meal plan, swap the rice for eggs')).messages[1];
  const cards = reply.cards as AiMealPlanCard[];
  expect(cards).toHaveLength(1);
  expect(cards[0].changes).toBe('Lunch: rice → eggs 120');
});
