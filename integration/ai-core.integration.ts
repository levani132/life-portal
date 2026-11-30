/**
 * Spec 053: tiers, the opt-in trial, the developer's AI settings, usage with pace warnings, and
 * the economics page, through the real API and Mongo. Providers are stubbed.
 */
import type { AiEconomics, AiSettingsView, AiUsageMe, MealGuessStatus, MyPlan } from '@life-portal/shared-types';
import { CONFIG } from '../apps/api/src/config/configuration';
import { MealGuessService, type MealGuesser } from '../apps/api/src/nutrition/meal-guess';
import { startApi, type TestApi } from './harness';

let api: TestApi;
let lastEffort: string | undefined;
beforeAll(async () => {
  api = await startApi();
  Object.assign(api.app.get(CONFIG), { anthropicApiKey: 'test-key', openaiApiKey: 'test-key' });
  const guesser = api.app.get(MealGuessService).guesser('anthropic') as MealGuesser & { available: boolean };
  Object.defineProperty(guesser, 'available', { value: true, configurable: true });
  guesser.guess = async (_model, _photos, _prompt, effort) => {
    lastEffort = effort;
    return {
    items: [{ name: 'Rice', searchTerm: 'rice', amount: 150, unit: 'g', confidence: 0.8, per100: { energyKcal: 130, proteinMg: 2700, carbMg: 28000, fatMg: 300 } }],
    usage: { inputTokens: 1500, outputTokens: 400, costMicros: 8000, ms: 900 },
    };
  };
});
afterAll(() => api?.close());

const photo = () => {
  const sof = [0xff, 0xc0, 0x00, 0x0b, 0x08, 0x01, 0xe0, 0x02, 0x80, 0x01, 0x01, 0x11, 0x00];
  return Buffer.from([0xff, 0xd8, ...sof, 0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0x00, 0xff, 0xd9]).toString('base64');
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 150));

describe('AI tiers and allowances', () => {
  it('offers an opt-in free week once, reminds gently, and the trial gets Plus’s allowance', async () => {
    const dana = await api.account('dana');
    const plan = (await api.call<MyPlan>(dana, 'GET', '/ai/plan')).body;
    expect(plan).toMatchObject({ tier: 'free', trialAvailable: true, trialDays: 7, offerTrialNow: true });
    // The reminder card, once seen, stays away for three weeks.
    expect((await api.call<MyPlan>(dana, 'POST', '/ai/plan/trial-offer-seen')).body.offerTrialNow).toBe(false);

    const started = (await api.call<MyPlan>(dana, 'POST', '/ai/plan/trial')).body;
    expect(started).toMatchObject({ tier: 'trial', source: 'trial', trialAvailable: false, offerTrialNow: false });
    expect(started.until).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect((await api.call(dana, 'POST', '/ai/plan/trial')).status).toBe(400);
    expect((await api.call<MealGuessStatus>(dana, 'GET', '/nutrition/meal-guess')).body).toMatchObject({ tier: 'trial', remainingMonth: 150 });
  });

  it('keeps the developer’s settings checked, with a history, and the economics developer-only', async () => {
    const owner = await api.account('owner');
    const stranger = await api.account('stranger');
    api.app.get<{ developerUserId?: string }>(CONFIG).developerUserId = owner.id;
    const view = (await api.call<AiSettingsView>(owner, 'GET', '/ai/admin/settings')).body;
    expect(view.tiers.free.photosPerMonth).toBe(3);
    expect(view.keys).toEqual({ anthropic: true, openai: true });

    const body = (change: (copy: AiSettingsView) => void) => {
      const copy = structuredClone(view);
      change(copy);
      return { tiers: copy.tiers, providers: copy.providers, trialDays: copy.trialDays, plusPriceCents: copy.plusPriceCents };
    };
    expect((await api.call(owner, 'PUT', '/ai/admin/settings', body((copy) => (copy.tiers.free.photoModel = 'gpt-99'))) ).status).toBe(400);
    expect((await api.call(owner, 'PUT', '/ai/admin/settings', body((copy) => (copy.tiers.free.photosPerMonth = -1)))).status).toBe(400);
    expect((await api.call(owner, 'PUT', '/ai/admin/settings', body((copy) => ((copy.tiers.free as unknown as { photoEffort: string }).photoEffort = 'extreme')))).status).toBe(400);
    expect(view.tiers.free).toMatchObject({ photoEffort: 'low', chatEffort: 'low' });
    const saved = (await api.call<AiSettingsView>(owner, 'PUT', '/ai/admin/settings', body((copy) => (copy.tiers.free.photosPerMonth = 5)))).body;
    expect(saved.tiers.free.photosPerMonth).toBe(5);
    expect(saved.history[0].summary).toContain('free.photosPerMonth: 3 → 5');
    expect((await api.call(stranger, 'PUT', '/ai/admin/settings', body(() => undefined))).status).toBe(403);
    expect((await api.call(stranger, 'GET', '/ai/admin/economics')).status).toBe(403);

    // The developer gives Plus and takes it back; nobody else can.
    expect((await api.call<MyPlan>(owner, 'PUT', `/ai/admin/plus/${stranger.id}`, { plus: true })).body).toMatchObject({ tier: 'plus', source: 'comp' });
    expect((await api.call<MyPlan>(owner, 'GET', `/ai/admin/plus/${stranger.id}`)).body.tier).toBe('plus');
    expect((await api.call(stranger, 'GET', `/ai/admin/plus/${stranger.id}`)).status).toBe(403);
    expect((await api.call<MyPlan>(owner, 'PUT', `/ai/admin/plus/${stranger.id}`, { plus: false })).body.tier).toBe('free');
    // Including to themselves, to use and test Plus.
    expect((await api.call<MyPlan>(owner, 'PUT', `/ai/admin/plus/${owner.id}`, { plus: true })).body).toMatchObject({ tier: 'plus', source: 'comp' });
    expect((await api.call<MyPlan>(owner, 'GET', '/ai/plan')).body.tier).toBe('plus');
    await api.call(owner, 'PUT', `/ai/admin/plus/${owner.id}`, { plus: false });

    // A provider over its monthly cap is not used: the fallback model is, and the person is told nothing new.
    await api.call(owner, 'PUT', '/ai/admin/settings', body((copy) => (copy.providers.anthropic.enabled = false)));
    const status = (await api.call<MealGuessStatus>(stranger, 'GET', '/nutrition/meal-guess')).body;
    expect(status.provider === 'anthropic').toBe(false);
    await api.call(owner, 'PUT', '/ai/admin/settings', body(() => undefined));
  });

  it('records each person’s month, warns on pace once, and adds it up for the developer', async () => {
    const owner = await api.account('owner');
    const erin = await api.account('erin');
    api.app.get<{ developerUserId?: string }>(CONFIG).developerUserId = owner.id;
    const view = (await api.call<AiSettingsView>(owner, 'GET', '/ai/admin/settings')).body;
    const tiers = { ...view.tiers, free: { ...view.tiers.free, photoModel: 'claude-haiku-5-5', photoFallbackModel: 'claude-haiku-5-5', photosPerMonth: 4 } };
    await api.call(owner, 'PUT', '/ai/admin/settings', { tiers, providers: view.providers, trialDays: view.trialDays, plusPriceCents: view.plusPriceCents });

    // The tier's effort reaches the provider.
    await api.call(owner, 'PUT', '/ai/admin/settings', { tiers: { ...tiers, free: { ...tiers.free, photoEffort: 'medium' } }, providers: view.providers, trialDays: view.trialDays, plusPriceCents: view.plusPriceCents });
    await api.call(erin, 'POST', '/nutrition/meal-guess?today=2026-11-05', { photo: photo(), consent: true });
    expect(lastEffort).toBe('medium');

    // Early in the month, 3 of 4 photos is on pace to run out: one warning, recorded.
    for (let index = 0; index < 3; index += 1) await api.call(erin, 'POST', '/nutrition/meal-guess?today=2026-12-05', { photo: photo(), consent: true });
    await settle();
    const usage = (await api.call<AiUsageMe>(erin, 'GET', '/ai/usage?today=2026-12-05')).body;
    expect(usage).toMatchObject({ tier: 'free', month: '2026-12', resetsOn: '2027-01-01', photos: { used: 3, limit: 4 }, onStandard: false });
    expect((await api.db.collection('ai_usage').findOne({ userId: erin.id, month: '2026-12' }))?.['warned']).toEqual({ pace: true });

    // The feedback from the review sheet counts corrections, by model only.
    expect((await api.call(erin, 'POST', '/ai/feedback?today=2026-12-05', { model: 'claude-haiku-5-5', itemsShown: 3, itemsRemoved: 1, amountsChanged: 2 })).status).toBe(204);

    const economics = (await api.call<AiEconomics>(owner, 'GET', '/ai/admin/economics?today=2026-12-05')).body;
    const free = economics.tiers.find((row) => row.tier === 'free')!;
    expect(free.active).toBeGreaterThanOrEqual(1);
    expect(free.photoCostMicros).toBeGreaterThanOrEqual(24000);
    expect(economics.providers.anthropic).toBeGreaterThanOrEqual(24000);
    expect(economics.quality.find((row) => row.model === 'claude-haiku-5-5')).toMatchObject({ itemsShown: 3, itemsRemoved: 1, amountsChanged: 2 });
    expect(economics.people.find((row) => row.userId === erin.id)).toMatchObject({ photos: 3, tier: 'free' });
  });
});
