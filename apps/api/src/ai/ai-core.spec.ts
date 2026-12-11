import { checkAiSettings, defaultAiSettings, describeChange } from './ai-core';

/** LP-336: Plus and the trial read meal photos with no monthly or daily limit; Free keeps its three. */
describe('AI settings: photo allowances with no limit (LP-336)', () => {
  it('starts Plus and the trial with no limit, Free with 3, and the hidden guard at 10 an hour', () => {
    const settings = defaultAiSettings();
    expect(settings.tiers.plus).toMatchObject({ photosPerMonth: null, photosPerDay: null });
    expect(settings.tiers.trial).toMatchObject({ photosPerMonth: null, photosPerDay: null });
    expect(settings.tiers.free).toMatchObject({ photosPerMonth: 3, photosPerDay: 3 });
    expect(settings.photosPerHour).toBe(10);
    expect(settings.photosHiddenPerDay).toBe(100);
  });

  it('gives Plus and the trial an assistant reserve of 300 credits, Free 20', () => {
    const settings = defaultAiSettings();
    expect(settings.tiers.plus.assistantReserveCredits).toBe(300);
    expect(settings.tiers.trial.assistantReserveCredits).toBe(300);
    expect(settings.tiers.free.assistantReserveCredits).toBe(20);
  });

  it('checks the hidden daily stop from 1 to 10,000, defaulting an older page to 100', () => {
    const input = defaultAiSettings();
    expect(checkAiSettings({ ...input, photosHiddenPerDay: 10_000 }).photosHiddenPerDay).toBe(10_000);
    expect(() => checkAiSettings({ ...input, photosHiddenPerDay: 0 })).toThrow('photosHiddenPerDay');
    expect(() => checkAiSettings({ ...input, photosHiddenPerDay: 10_001 })).toThrow('photosHiddenPerDay');
    const { photosHiddenPerDay: _omitted, ...older } = input;
    expect(checkAiSettings(older as typeof input).photosHiddenPerDay).toBe(100);
    expect(describeChange(input, { ...input, photosHiddenPerDay: 80 })).toContain('photosHiddenPerDay: 100 → 80');
  });

  it('accepts null as no limit and keeps 0 as none; anything else must be a whole number', () => {
    const input = defaultAiSettings();
    input.tiers.free.photosPerDay = 0;
    const checked = checkAiSettings(input);
    expect(checked.tiers.plus.photosPerMonth).toBeNull();
    expect(checked.tiers.free.photosPerDay).toBe(0);
    const bad = defaultAiSettings();
    (bad.tiers.plus as { photosPerMonth: unknown }).photosPerMonth = 'lots';
    expect(() => checkAiSettings(bad)).toThrow('plus.photosPerMonth');
    (bad.tiers.plus as { photosPerMonth: unknown }).photosPerMonth = undefined;
    expect(() => checkAiSettings(bad)).toThrow('plus.photosPerMonth');
  });

  it('checks the hourly guard, and gives an older page that does not send it the default', () => {
    const input = defaultAiSettings();
    expect(checkAiSettings({ ...input, photosPerHour: 25 }).photosPerHour).toBe(25);
    expect(() => checkAiSettings({ ...input, photosPerHour: 0 })).toThrow('photosPerHour');
    const { photosPerHour: _omitted, ...older } = input;
    expect(checkAiSettings(older as typeof input).photosPerHour).toBe(10);
  });

  it('writes "no limit" in the history, and the hourly guard when it changes', () => {
    const before = defaultAiSettings();
    const after = structuredClone(before);
    after.tiers.plus.photosPerMonth = 300;
    after.tiers.free.photosPerDay = null;
    after.photosPerHour = 12;
    const summary = describeChange(before, after);
    expect(summary).toContain('plus.photosPerMonth: no limit → 300');
    expect(summary).toContain('free.photosPerDay: 3 → no limit');
    expect(summary).toContain('photosPerHour: 10 → 12');
  });
});
