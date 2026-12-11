/**
 * Spec 053: tiers, the opt-in trial, the developer's AI settings, usage with pace warnings, and
 * the economics page, through the real API and Mongo. Providers are stubbed.
 */
import type { AiEconomics, AiSettingsView, AiUsageMe, MealGuessStatus, MyPlan } from '@life-portal/shared-types';
import { CONFIG } from '../apps/api/src/config/configuration';
import { MealGuessService, type MealGuesser } from '../apps/api/src/nutrition/meal-guess';
import { AiCoreService } from '../apps/api/src/ai/ai-core';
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
  it('offers an opt-in free week once, reminds gently, and the trial gets Plus’s photos with no limit', async () => {
    const dana = await api.account('dana');
    const plan = (await api.call<MyPlan>(dana, 'GET', '/ai/plan')).body;
    expect(plan).toMatchObject({ tier: 'free', trialAvailable: true, trialDays: 7, offerTrialNow: true });
    // The reminder card, once seen, stays away for three weeks.
    expect((await api.call<MyPlan>(dana, 'POST', '/ai/plan/trial-offer-seen')).body.offerTrialNow).toBe(false);

    const started = (await api.call<MyPlan>(dana, 'POST', '/ai/plan/trial')).body;
    expect(started).toMatchObject({ tier: 'trial', source: 'trial', trialAvailable: false, offerTrialNow: false });
    expect(started.until).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect((await api.call(dana, 'POST', '/ai/plan/trial')).status).toBe(400);
    expect((await api.call<MealGuessStatus>(dana, 'GET', '/nutrition/meal-guess')).body).toMatchObject({ tier: 'trial', remainingMonth: null, remainingToday: null });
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

  it('gives Plus photos with no allowance, a hidden 10-an-hour guard on every photo route, and flags 100+ a day (LP-336)', async () => {
    const owner = await api.account('owner');
    const gil = await api.account('gil');
    api.app.get<{ developerUserId?: string }>(CONFIG).developerUserId = owner.id;
    await api.call(owner, 'PUT', `/ai/admin/plus/${gil.id}`, { plus: true });
    const view = (await api.call<AiSettingsView>(owner, 'GET', '/ai/admin/settings')).body;
    expect(view.tiers.plus).toMatchObject({ photosPerMonth: null, photosPerDay: null });
    expect(view.photosPerHour).toBe(10);

    // Ten in the hour, past what a day used to allow (well past nothing: there is no day limit).
    for (let index = 0; index < 10; index += 1) expect((await api.call(gil, 'POST', '/nutrition/meal-guess?today=2026-12-11', { photo: photo(), consent: true })).status).toBe(200);
    await settle();
    const usage = (await api.call<AiUsageMe>(gil, 'GET', '/ai/usage?today=2026-12-11')).body;
    expect(usage.photos).toEqual({ used: 10, limit: null });

    // The eleventh: a neutral message with when the next is possible, never a number.
    const refused = await api.call<{ code: string; message: string; retryAt: string }>(gil, 'POST', '/nutrition/meal-guess?today=2026-12-11', { photo: photo(), consent: true });
    expect(refused.status).toBe(429);
    expect(refused.body).toMatchObject({ code: 'AI_RATE_LIMIT', message: 'Too many photos in a short time. Try again in a few minutes.' });
    expect(Date.parse(refused.body.retryAt)).toBeGreaterThan(Date.now() + 55 * 60_000);
    expect(refused.body.message).not.toMatch(/\d/);
    const status = (await api.call<MealGuessStatus>(gil, 'GET', '/nutrition/meal-guess?today=2026-12-11')).body;
    expect(status).toMatchObject({ enabled: true, remainingToday: 0, limitMessage: 'Too many photos in a short time. Try again in a few minutes.' });
    // The coach's second look at a photo goes through the same guard.
    await expect(api.app.get(MealGuessService).lookAgain(gil.id, '2026-12-11', photo(), 'How much rice?')).rejects.toMatchObject({ response: { code: 'AI_RATE_LIMIT' } });

    // An hour later (the stored times moved back) the photos are open again.
    await api.db.collection('ai_photo_times').updateMany({ userId: gil.id }, [{ $set: { createdAt: { $subtract: ['$createdAt', 3_600_000] } } }]);
    expect((await api.call(gil, 'POST', '/nutrition/meal-guess?today=2026-12-11', { photo: photo(), consent: true })).status).toBe(200);

    // The developer can loosen the guard; an older page that does not send it keeps it.
    const save = (extra: Record<string, unknown>) => api.call<AiSettingsView>(owner, 'PUT', '/ai/admin/settings', { tiers: view.tiers, providers: view.providers, trialDays: view.trialDays, plusPriceCents: view.plusPriceCents, ...extra });
    const loosened = await save({ photosPerHour: 20, creditMicros: view.creditMicros, topUpPacks: view.topUpPacks });
    expect(loosened.status).toBe(200);
    expect(loosened.body.photosPerHour).toBe(20);
    expect(loosened.body.history[0].summary).toContain('photosPerHour: 10 → 20');
    expect((await save({ photosPerHour: 0 })).status).toBe(400);
    expect((await save({ tiers: { ...view.tiers, plus: { ...view.tiers.plus, photosPerDay: 40 } } })).body.history[0].summary).toContain('plus.photosPerDay: no limit → 40');
    await save({});

    // Reaching the daily stop (100, or the setting) lists the account for the developer; 99 does not.
    await api.db.collection('ai_day_counts').insertMany([
      { userId: gil.id, day: '2026-12-09', photos: 101, followUps: 0, chatMessages: 0 },
      { userId: gil.id, day: '2026-12-08', photos: 100, followUps: 0, chatMessages: 0 },
      { userId: gil.id, day: '2026-12-07', photos: 99, followUps: 0, chatMessages: 0 },
      { userId: gil.id, day: '2026-10-01', photos: 300, followUps: 0, chatMessages: 0 },
    ]);
    const economics = (await api.call<AiEconomics>(owner, 'GET', '/ai/admin/economics?today=2026-12-11')).body;
    expect(economics.photoStopPerDay).toEqual({ trial: 50, free: 100, plus: 100 });
    expect(economics.photoFlags.filter((flag) => flag.userId === gil.id)).toEqual([
      { userId: gil.id, name: expect.any(String), tier: 'plus', day: '2026-12-09', photos: 101 },
      { userId: gil.id, name: expect.any(String), tier: 'plus', day: '2026-12-08', photos: 100 },
    ]);
  });

  it('pauses photos for the rest of the person’s day at the hidden daily stop, with the same message (LP-336)', async () => {
    const owner = await api.account('owner');
    const hal = await api.account('hal');
    api.app.get<{ developerUserId?: string }>(CONFIG).developerUserId = owner.id;
    await api.call(owner, 'PUT', `/ai/admin/plus/${hal.id}`, { plus: true });
    const view = (await api.call<AiSettingsView>(owner, 'GET', '/ai/admin/settings')).body;
    expect([view.tiers.plus.photosHiddenPerDay, view.tiers.trial.photosHiddenPerDay]).toEqual([100, 50]);
    // 99 read today: the 100th is read.
    await api.db.collection('ai_day_counts').insertOne({ userId: hal.id, day: '2026-12-11', photos: 99, followUps: 0, chatMessages: 0 });
    expect((await api.call(hal, 'POST', '/nutrition/meal-guess?today=2026-12-11', { photo: photo(), consent: true })).status).toBe(200);
    await settle();
    // The 101st waits for the person's next day: the hourly guard's message, never a number.
    const refused = await api.call<{ code: string; message: string; retryAt: string }>(hal, 'POST', '/nutrition/meal-guess?today=2026-12-11', { photo: photo(), consent: true });
    expect(refused.status).toBe(429);
    expect(refused.body).toEqual(expect.objectContaining({ code: 'AI_RATE_LIMIT', message: 'Too many photos in a short time. Try again in a few minutes.', retryAt: '2026-12-12' }));
    expect((await api.call<MealGuessStatus>(hal, 'GET', '/nutrition/meal-guess?today=2026-12-11')).body).toMatchObject({ enabled: true, remainingToday: 0, limitMessage: 'Too many photos in a short time. Try again in a few minutes.' });
    // Never on the usage page: no limit, no bar.
    expect((await api.call<AiUsageMe>(hal, 'GET', '/ai/usage?today=2026-12-11')).body.photos.limit).toBeNull();
    // The next day it is open again.
    expect((await api.call(hal, 'POST', '/nutrition/meal-guess?today=2026-12-12', { photo: photo(), consent: true })).status).toBe(200);
    // The developer sets the stop; the list is measured against it.
    const withStop = (stop: number) => ({ tiers: { ...view.tiers, plus: { ...view.tiers.plus, photosHiddenPerDay: stop } }, providers: view.providers, trialDays: view.trialDays, plusPriceCents: view.plusPriceCents });
    const saved = await api.call<AiSettingsView>(owner, 'PUT', '/ai/admin/settings', withStop(150));
    expect(saved.body.tiers.plus.photosHiddenPerDay).toBe(150);
    expect(saved.body.history[0].summary).toContain('plus.photosHiddenPerDay: 100 → 150');
    expect((await api.call(hal, 'POST', '/nutrition/meal-guess?today=2026-12-11', { photo: photo(), consent: true })).status).toBe(200);
    expect((await api.call<AiEconomics>(owner, 'GET', '/ai/admin/economics?today=2026-12-11')).body.photoStopPerDay.plus).toBe(150);
    expect((await api.call(owner, 'PUT', '/ai/admin/settings', withStop(0))).status).toBe(400);
    await api.call(owner, 'PUT', '/ai/admin/settings', { tiers: view.tiers, providers: view.providers, trialDays: view.trialDays, plusPriceCents: view.plusPriceCents });
  });

  it('turns the stored Plus and trial allowances into no limit once, and never again (LP-336)', async () => {
    const owner = await api.account('owner');
    api.app.get<{ developerUserId?: string }>(CONFIG).developerUserId = owner.id;
    const settings = api.db.collection('ai_settings');
    const row = await settings.findOne({ key: 'main' });
    const value = structuredClone(row!['value']);
    for (const tier of ['plus', 'trial']) Object.assign(value.tiers[tier], { photosPerMonth: 150, photosPerDay: 30 });
    delete value.photosPerHour;
    await settings.updateOne({ key: 'main' }, { $set: { value }, $unset: { migrations: '' } });
    const core = api.app.get(AiCoreService) as unknown as { migratePhotoLimits(): Promise<void>; cache?: unknown };
    await core.migratePhotoLimits();
    const view = (await api.call<AiSettingsView>(owner, 'GET', '/ai/admin/settings')).body;
    expect(view.tiers.plus).toMatchObject({ photosPerMonth: null, photosPerDay: null });
    expect(view.tiers.trial).toMatchObject({ photosPerMonth: null, photosPerDay: null });
    expect(view.tiers.free).toMatchObject({ photosPerMonth: value.tiers.free.photosPerMonth, photosPerDay: value.tiers.free.photosPerDay });
    expect(view.photosPerHour).toBe(10);
    expect(view.history[0].summary).toContain('no monthly or daily limit');
    // The developer sets a limit again: the change never comes back over it.
    await api.call(owner, 'PUT', '/ai/admin/settings', { tiers: { ...view.tiers, plus: { ...view.tiers.plus, photosPerMonth: 500 } }, providers: view.providers, trialDays: view.trialDays, plusPriceCents: view.plusPriceCents });
    await core.migratePhotoLimits();
    core.cache = undefined;
    expect((await api.call<AiSettingsView>(owner, 'GET', '/ai/admin/settings')).body.tiers.plus.photosPerMonth).toBe(500);
    await api.call(owner, 'PUT', '/ai/admin/settings', { tiers: view.tiers, providers: view.providers, trialDays: view.trialDays, plusPriceCents: view.plusPriceCents });
  });

  it('moves Plus’s and the trial’s assistant reserve from 100 to 300 once, never over a later save (LP-336)', async () => {
    const owner = await api.account('owner');
    api.app.get<{ developerUserId?: string }>(CONFIG).developerUserId = owner.id;
    const settings = api.db.collection('ai_settings');
    const core = api.app.get(AiCoreService) as unknown as { migrateAssistantReserve(): Promise<void>; cache?: unknown };
    const reset = async (reserves: { plus: number; trial: number }) => {
      const value = structuredClone((await settings.findOne({ key: 'main' }))!['value']);
      value.tiers.plus.assistantReserveCredits = reserves.plus;
      value.tiers.trial.assistantReserveCredits = reserves.trial;
      // As stored after LP-336's first deploy: its photo change done, this one not.
      await settings.updateOne({ key: 'main' }, { $set: { value, migrations: ['lp336-no-photo-limits'] } });
      core.cache = undefined;
    };
    const reserves = async () => {
      core.cache = undefined;
      const view = (await api.call<AiSettingsView>(owner, 'GET', '/ai/admin/settings')).body;
      return { plus: view.tiers.plus.assistantReserveCredits, trial: view.tiers.trial.assistantReserveCredits, free: view.tiers.free.assistantReserveCredits, view };
    };

    await reset({ plus: 100, trial: 100 });
    await core.migrateAssistantReserve();
    const after = await reserves();
    expect(after).toMatchObject({ plus: 300, trial: 300, free: 20 });
    expect(after.view.history[0].summary).toContain('Assistant reserve 100 → 300');
    // Once: a later value stays, whatever it is.
    await settings.updateOne({ key: 'main' }, { $set: { 'value.tiers.plus.assistantReserveCredits': 100 } });
    await core.migrateAssistantReserve();
    expect((await reserves()).plus).toBe(100);

    // A value the owner chose (not the old 100) is never replaced.
    await reset({ plus: 150, trial: 100 });
    await core.migrateAssistantReserve();
    expect(await reserves()).toMatchObject({ plus: 150, trial: 300 });

    // A save marks it done: the owner's 100, saved after this deploy, stays 100.
    await reset({ plus: 100, trial: 100 });
    const { view } = await reserves();
    await api.call(owner, 'PUT', '/ai/admin/settings', { tiers: view.tiers, providers: view.providers, trialDays: view.trialDays, plusPriceCents: view.plusPriceCents });
    await core.migrateAssistantReserve();
    expect(await reserves()).toMatchObject({ plus: 100, trial: 100 });
    expect((await settings.findOne({ key: 'main' }))!['migrations']).toEqual(expect.arrayContaining(['lp336-no-photo-limits', 'lp336-assistant-reserve-300']));
  });

  it('gives the free week a quarter of Plus’s month and half its daily stop, moving stored defaults once (LP-336)', async () => {
    const owner = await api.account('owner');
    const ida = await api.account('ida');
    api.app.get<{ developerUserId?: string }>(CONFIG).developerUserId = owner.id;
    const settings = api.db.collection('ai_settings');
    const core = api.app.get(AiCoreService) as unknown as { migrateTrialQuarter(): Promise<void>; cache?: unknown };
    const trial = async () => {
      core.cache = undefined;
      return (await api.call<AiSettingsView>(owner, 'GET', '/ai/admin/settings')).body;
    };
    const quarter = { creditsPerMonth: 100, assistantReserveCredits: 75, budgetMicros: 250_000, photosHiddenPerDay: 50 };

    // As stored before: the old trial defaults, the stop still global, this change not applied.
    const old = async (fields: Record<string, number>) => {
      const value = structuredClone((await settings.findOne({ key: 'main' }))!['value']);
      delete value.tiers.trial.photosHiddenPerDay;
      Object.assign(value.tiers.trial, fields);
      value.photosHiddenPerDay = 100;
      await settings.updateOne({ key: 'main' }, { $set: { value, migrations: ['lp336-no-photo-limits', 'lp336-assistant-reserve-300'] } });
    };
    await old({ creditsPerMonth: 150, assistantReserveCredits: 300, budgetMicros: 1_000_000 });
    const plusBefore = (await trial()).tiers.plus;
    await core.migrateTrialQuarter();
    let view = await trial();
    expect(view.tiers.trial).toMatchObject(quarter);
    // Daily and hourly rates stay Plus's; Plus and Free are untouched.
    expect(view.tiers.trial).toMatchObject({ chatMessagesPerDay: view.tiers.plus.chatMessagesPerDay, followUpsPerDay: view.tiers.plus.followUpsPerDay, photosPerMonth: null, photosPerDay: null });
    expect(view.tiers.plus).toEqual(plusBefore);
    expect(view.history[0].summary).toContain('trial.creditsPerMonth: 150 → 100');

    // Once: a later value stays.
    await settings.updateOne({ key: 'main' }, { $set: { 'value.tiers.trial.creditsPerMonth': 150 } });
    await core.migrateTrialQuarter();
    expect((await trial()).tiers.trial.creditsPerMonth).toBe(150);

    // A value the owner chose is kept; only previous defaults (here the old 100 reserve) move.
    await old({ creditsPerMonth: 120, assistantReserveCredits: 100, budgetMicros: 500_000 });
    await core.migrateTrialQuarter();
    expect((await trial()).tiers.trial).toMatchObject({ creditsPerMonth: 120, assistantReserveCredits: 75, budgetMicros: 500_000, photosHiddenPerDay: 50 });

    // A save marks it done: the owner's 150 credits, saved after this deploy, stay.
    await old({ creditsPerMonth: 150, assistantReserveCredits: 300, budgetMicros: 1_000_000 });
    view = await trial();
    await api.call(owner, 'PUT', '/ai/admin/settings', { tiers: view.tiers, providers: view.providers, trialDays: view.trialDays, plusPriceCents: view.plusPriceCents });
    await core.migrateTrialQuarter();
    expect((await trial()).tiers.trial).toMatchObject({ creditsPerMonth: 150, budgetMicros: 1_000_000 });

    // Back to the defaults; the trial's 50-a-day stop holds for a person in the free week.
    await api.call(owner, 'PUT', '/ai/admin/settings', { tiers: { ...view.tiers, trial: { ...view.tiers.trial, ...quarter } }, providers: view.providers, trialDays: view.trialDays, plusPriceCents: view.plusPriceCents });
    core.cache = undefined;
    await api.db.collection('entitlements').updateOne({ userId: ida.id }, { $set: { trialStartedOn: '2026-12-10', trialUntil: '2026-12-17' } }, { upsert: true });
    await api.db.collection('ai_day_counts').insertOne({ userId: ida.id, day: '2026-12-11', photos: 50, followUps: 0, chatMessages: 0 });
    const refused = await api.call<{ code: string; retryAt: string }>(ida, 'POST', '/nutrition/meal-guess?today=2026-12-11', { photo: photo(), consent: true });
    expect(refused.status).toBe(429);
    expect(refused.body).toMatchObject({ code: 'AI_RATE_LIMIT', retryAt: '2026-12-12' });
  });
});
