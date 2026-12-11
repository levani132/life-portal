import { AiCoreService } from '../ai/ai-core';
import { FakeModel } from '../training/fake-model.testing';

/**
 * LP-279: the creator grant is its own Plus source. The tier honours it exactly like a paid Plus,
 * to its last day; revoking ends it; a payment's grant and the creator's never touch each other.
 */
function service() {
  const entitlements = new FakeModel([['userId']]);
  const ai = new AiCoreService(
    new FakeModel() as never,
    entitlements as never,
    // Settings: none saved, so the defaults (plan() reads the free week's length).
    Object.assign(new FakeModel(), { db: { collection: () => ({ findOne: async () => null }) } }) as never,
    new FakeModel() as never,
    new FakeModel() as never,
    new FakeModel() as never,
    new FakeModel() as never,
    new FakeModel() as never,
    new FakeModel() as never,
    new FakeModel() as never,
    {} as never,
    { register: () => undefined } as never,
    {} as never,
  );
  return ai;
}

describe('creator Plus (LP-279)', () => {
  it('is Plus from the creator source, with no end unless one is set, and revoking ends it', async () => {
    const ai = service();
    expect(await ai.tierOf('ana', '2026-12-08')).toBe('free');
    await ai.setCreatorPlus('ana', {});
    expect(await ai.tierOf('ana', '2026-12-08')).toBe('plus');
    expect(await ai.tierOf('ana', '2030-01-01')).toBe('plus');
    expect((await ai.plan('ana', '2026-12-08')).source).toBe('creator');
    expect((await ai.creatorGrants(['ana', 'ben'])).get('ana')).toEqual({ active: true });
    await ai.setCreatorPlus('ana', null);
    expect(await ai.tierOf('ana', '2026-12-08')).toBe('free');
    expect((await ai.creatorGrants(['ana'])).size).toBe(0);
  });

  it('ends on its last day', async () => {
    const ai = service();
    await ai.setCreatorPlus('ana', { until: '2026-12-31' });
    expect(await ai.plan('ana', '2026-12-31')).toMatchObject({ tier: 'plus', source: 'creator', until: '2026-12-31' });
    expect(await ai.tierOf('ana', '2027-01-01')).toBe('free');
  });

  it('leaves a payment alone, and a payment ending leaves it alone', async () => {
    const ai = service();
    await ai.setPaidPlus('ana', 'paddle', true, '2027-01-08');
    await ai.setCreatorPlus('ana', {});
    await ai.setCreatorPlus('ana', null);
    expect(await ai.plan('ana', '2026-12-08')).toMatchObject({ tier: 'plus', source: 'paddle', until: '2027-01-08' });
    await ai.setCreatorPlus('ana', {});
    await ai.setPaidPlus('ana', 'paddle', false);
    expect(await ai.plan('ana', '2026-12-08')).toMatchObject({ tier: 'plus', source: 'creator' });
  });
});
