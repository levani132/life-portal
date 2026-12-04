/**
 * LP-119/120/121: the AI coach reads the person's training and proposes training and meal plans,
 * through the real API and Mongo with a scripted model. Its tools read only the person's own
 * training; a plan is saved only when the person taps Save, as one of their own plans.
 */
import { randomUUID } from 'node:crypto';
import type { AiChatMessage, AiChatSendResult, AiChatView, AiMealPlanCard, AiTrainingPlanCard, PlanList } from '@life-portal/shared-types';
import { CONFIG } from '../apps/api/src/config/configuration';
import { AiChatService } from '../apps/api/src/ai/ai-chat';
import type { ChatProvider } from '../apps/api/src/ai/chat-providers';
import { startApi, type Account, type TestApi } from './harness';

let api: TestApi;
let script: (execute: (name: string, input: unknown) => Promise<string>) => Promise<string>;
const contexts: string[] = [];

beforeAll(async () => {
  api = await startApi();
  Object.assign(api.app.get(CONFIG), { anthropicApiKey: 'test-key', openaiApiKey: 'test-key' });
  for (const name of ['anthropic', 'openai'] as const) {
    const provider = api.app.get(AiChatService).provider(name) as ChatProvider & { available: boolean };
    Object.defineProperty(provider, 'available', { value: true, configurable: true });
    provider.turn = async (_model, turn, execute) => {
      contexts.push(turn.context);
      return { text: await script(execute), usage: { inputTokens: 2000, outputTokens: 100, costMicros: 250 } };
    };
  }
});
afterAll(() => api?.close());

const today = () => new Date().toISOString().slice(0, 10);
const send = async (who: Account, text: string) => (await api.call<AiChatSendResult>(who, 'POST', `/ai/chat/messages?today=${today()}`, { text })).body;

async function workout(who: Account, exerciseId: string, kg: number) {
  const started = (await api.call<{ id: string }>(who, 'POST', '/training/sessions', { requestId: randomUUID(), day: today() })).body;
  const row = (await api.call<{ id: string }>(who, 'POST', `/training/sessions/${started.id}/exercises`, { requestId: randomUUID(), exerciseId })).body;
  for (let set = 0; set < 3; set++) await api.call(who, 'POST', `/training/sessions/${started.id}/exercises/${row.id}/sets`, { requestId: randomUUID(), reps: 8, weightGrams: kg * 1000 });
  await api.call(who, 'POST', `/training/sessions/${started.id}/finish`, { endedAt: new Date().toISOString() });
  return started.id;
}

it('reads training, proposes a training plan and a meal plan, and saves each only on Save', async () => {
  const ana = await api.account('coach-ana');
  const other = await api.account('coach-other');
  const view = (await api.call<AiChatView>(ana, 'GET', `/ai/chat?today=${today()}`)).body;
  await api.call(ana, 'POST', '/ai/chat/consent', { provider: view.provider });

  const press = (await api.call<{ id: string }>(ana, 'POST', '/training/exercises', { name: 'Coach press', primaryMuscles: ['chest'], equipmentType: 'barbell', measure: 'weight_reps' })).body.id;
  const sessionId = await workout(ana, press, 60);
  // Someone else's workout is never read.
  const otherPress = (await api.call<{ id: string }>(other, 'POST', '/training/exercises', { name: 'Other press', primaryMuscles: ['chest'], equipmentType: 'barbell', measure: 'weight_reps' })).body.id;
  const otherSession = await workout(other, otherPress, 100);
  const oats = (await api.call<{ id: string }>(ana, 'POST', '/nutrition/foods', { name: 'Coach oats', unit: 'g', servingSize: 60, entryMode: 'per_100', energyKcal: 380, proteinMg: 13_000, fatMg: 7_000, carbMg: 60_000 })).body.id;

  const seen: string[] = [];
  script = async (execute) => {
    seen.push(await execute('get_training', { days: 14 }));
    seen.push(await execute('get_workout', { id: sessionId }));
    seen.push(await execute('get_workout', { id: otherSession }));
    seen.push(await execute('get_exercise', { name: 'coach press' }));
    // Several names in one call: each with its own matches.
    seen.push(await execute('search_exercises', { query: 'coach press; zzqxv', muscle: '', equipment: '' }));
    const found = await execute('search_exercises', { query: 'coach press', muscle: '', equipment: '' });
    seen.push(found);
    const ref = /ex:[0-9a-f]{24}/.exec(found)![0];
    seen.push(await execute('propose_workout_plan', { name: 'Coach strength', description: 'Three days a week.', workouts: [{ name: 'Day A', exercises: [{ ref, sets: 3, reps: 6, repsMax: 10, seconds: 0, weightKg: 62.5, restSeconds: 150, note: 'Slow down' }, { ref: 'ex:000000000000000000000000', sets: 3, reps: 8, repsMax: 0, seconds: 0, weightKg: 0, restSeconds: 90, note: '' }] }] }));
    seen.push(await execute('propose_meal_plan', { name: 'Coach day', description: '', days: [{ name: 'Day 1', meals: [{ slot: 'breakfast', ref: `own:${oats}`, amount: 80 }, { slot: 'lunch', ref: 'own:000000000000000000000000', amount: 100 }] }] }));
    return 'Two cards are ready: tap Save on each.';
  };
  const reply = (await send(ana, 'Make me a plan')).messages[1];

  expect(contexts.at(-1)).toContain('Training: 1 workout(s) this week');
  expect(seen[0]).toContain('Coach press');
  expect(seen[0]).not.toContain('Other press');
  expect(seen[1]).toContain('Coach press: 60 kg × 8, 60 kg × 8, 60 kg × 8');
  expect(seen[2]).toBe('No such workout.');
  expect(seen[3]).toContain('estimated 1RM');
  expect(seen[4]).toMatch(/coach press:\nex:[0-9a-f]{24} \| Coach press/);
  expect(seen[4]).toContain('zzqxv:\n(nothing found)');
  expect(seen[6]).toContain('Left out');
  const [trainingCard, mealCard] = reply.cards as [AiTrainingPlanCard, AiMealPlanCard];
  expect(trainingCard).toMatchObject({ kind: 'trainingPlan', status: 'proposed', plan: { name: 'Coach strength', workouts: [{ name: 'Day A', exercises: [{ exerciseId: press, name: 'Coach press', restSeconds: 150, note: 'Slow down' }] }] } });
  expect(trainingCard.plan.workouts[0].exercises[0].targets).toEqual([1, 2, 3].map(() => ({ type: 'working', reps: 6, repsMax: 10, weightGrams: 62_500 })));
  expect(mealCard).toMatchObject({ kind: 'mealPlan', plan: { name: 'Coach day', days: [{ name: 'Day 1', entries: [{ slot: 'breakfast', name: 'Coach oats', amount: 80, energyKcal: 304 }] }] } });

  // Nothing is saved until Save.
  const ownPlans = async () => (await api.call<PlanList>(ana, 'GET', '/training/plans')).body.own.map((plan) => plan.name);
  expect(await ownPlans()).not.toContain('Coach strength');
  // Someone else cannot save Ana's card.
  expect((await api.call(other, 'POST', `/ai/chat/messages/${reply.id}/cards/${trainingCard.id}/log`)).status).toBe(404);

  const saved = (await api.call<AiChatMessage>(ana, 'POST', `/ai/chat/messages/${reply.id}/cards/${trainingCard.id}/log`)).body;
  const savedCard = saved.cards!.find((card) => card.id === trainingCard.id) as AiTrainingPlanCard;
  expect(savedCard).toMatchObject({ status: 'logged', planId: expect.any(String) });
  expect(await ownPlans()).toContain('Coach strength');
  // Twice is once.
  await api.call(ana, 'POST', `/ai/chat/messages/${reply.id}/cards/${trainingCard.id}/log`);
  expect((await ownPlans()).filter((name) => name === 'Coach strength')).toHaveLength(1);

  const meal = (await api.call<AiChatMessage>(ana, 'POST', `/ai/chat/messages/${reply.id}/cards/${mealCard.id}/log`)).body;
  const mealSaved = meal.cards!.find((card) => card.id === mealCard.id) as AiMealPlanCard;
  expect(mealSaved.mealPlanId).toEqual(expect.any(String));
  const mealPlans = (await api.call<{ id: string; name: string }[]>(ana, 'GET', '/nutrition/meal-plans')).body;
  expect(mealPlans.map((plan) => plan.name)).toContain('Coach day');
});
