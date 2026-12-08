import { ForbiddenException } from '@nestjs/common';
import { Types } from 'mongoose';
import { FakeModel } from '../training/fake-model.testing';
import { CreatorsService, cleanHandle } from './creators.module';

const DEV = new Types.ObjectId().toHexString();
const ANA = new Types.ObjectId().toHexString();
const BEN = new Types.ObjectId().toHexString();
const TODAY = '2026-12-08';
const TRYBE_ID = 'creator_0f8fad5b-d9cb-469f-a165-70867728950e';

function world(trybe: Record<string, unknown> = {}) {
  const rows = new FakeModel([['userId']]);
  const grants = new Map<string, { active: boolean; until?: string } | null>();
  const reminders: { type: string; recipientId: string; targetId: string }[] = [];
  const ai = {
    setCreatorPlus: async (id: string, grant: { until?: string } | null) => void grants.set(id, grant ? { active: true, ...(grant.until ? { until: grant.until } : {}) } : null),
    creatorGrants: async (ids: string[]) => new Map(ids.flatMap((id) => (grants.get(id) ? [[id, grants.get(id)!] as const] : []))),
  };
  const access = {
    requireDeveloper: (id: string) => {
      if (id !== DEV) throw new ForbiddenException('Developer access required.');
    },
  };
  const social = { authors: async (ids: string[]) => new Map(ids.map((id) => [id, { userId: id, displayName: id === ANA ? 'Ana K' : 'Ben', username: id === ANA ? 'ana' : 'ben' }])) };
  const notifications = { register: () => undefined, remind: async (input: (typeof reminders)[number]) => void reminders.push(input) };
  const service = new CreatorsService(rows as never, access as never, ai as never, social as never, notifications as never, trybe as never);
  return { service, rows, grants, reminders };
}

const application = { name: ' Ana Kapanadze ', handles: { instagram: ' @ana.eats ', tiktok: '', youtube: undefined }, trybeName: 'ana@example.com', note: ' Food videos. ' };

describe('CreatorsService (LP-279)', () => {
  it('takes one application per account, with at least one handle, and grants nothing', async () => {
    const w = world();
    expect(await w.service.mine(ANA)).toEqual({ status: 'none' });
    await expect(w.service.apply(ANA, { ...application, handles: { instagram: ' @ ' } })).rejects.toMatchObject({ response: { code: 'HANDLE_NEEDED' } });
    const mine = await w.service.apply(ANA, application);
    expect(mine).toMatchObject({ status: 'pending', name: 'Ana Kapanadze', handles: { instagram: 'ana.eats' }, trybeName: 'ana@example.com', note: 'Food videos.' });
    await expect(w.service.apply(ANA, application)).rejects.toMatchObject({ response: { code: 'ALREADY_APPLIED' } });
    expect(w.grants.size).toBe(0);
    expect(w.reminders).toEqual([]);
  });

  it('takes an application without a Trybe name (LP-294): someone not on Trybe yet still applies', async () => {
    const w = world();
    const withoutTrybe = { name: application.name, handles: application.handles, note: application.note };
    expect(await w.service.apply(ANA, withoutTrybe)).not.toHaveProperty('trybeName');
    expect(await w.service.apply(BEN, { ...application, trybeName: '   ' })).not.toHaveProperty('trybeName');
    const reviews = await w.service.list(DEV, TODAY);
    expect(reviews).toHaveLength(2);
    for (const review of reviews) expect(review).not.toHaveProperty('trybeName');
    expect(w.grants.size).toBe(0);
  });

  it('lets only the developer see and decide', async () => {
    const w = world();
    await w.service.apply(ANA, application);
    await expect(w.service.list(ANA, TODAY)).rejects.toThrow(ForbiddenException);
    await expect(w.service.approve(ANA, ANA, {}, TODAY)).rejects.toThrow(ForbiddenException);
    await expect(w.service.decline(ANA, ANA, {})).rejects.toThrow(ForbiddenException);
    await expect(w.service.revoke(ANA, ANA, {})).rejects.toThrow(ForbiddenException);
    await expect(w.service.link(ANA, ANA, TRYBE_ID)).rejects.toThrow(ForbiddenException);
    await expect(w.service.trybeCreators(ANA)).rejects.toThrow(ForbiddenException);
    await expect(w.service.performance(ANA, ANA, TODAY)).rejects.toThrow(ForbiddenException);
    expect(w.grants.size).toBe(0);
  });

  it('approves a pending application: creator Plus on, without an end unless one is given, and the creator is told', async () => {
    const w = world();
    await w.service.apply(ANA, application);
    await expect(w.service.approve(DEV, ANA, { plusUntil: '2026-12-01' }, TODAY)).rejects.toMatchObject({ response: { code: 'UNTIL_PAST' } });
    expect(await w.service.approve(DEV, ANA, {}, TODAY)).toMatchObject({ status: 'approved' });
    expect(w.grants.get(ANA)).toEqual({ active: true });
    expect(w.reminders).toEqual([{ type: 'creatorProgram', recipientId: ANA, targetId: 'approved' }]);
    const [review] = await w.service.list(DEV, TODAY);
    expect(review).toMatchObject({ userId: ANA, displayName: 'Ana K', username: 'ana', status: 'approved', plus: { active: true, since: expect.any(String) } });
    expect(review.plus?.until).toBeUndefined();
    // Not pending any more: a second approval or a decline is refused.
    await expect(w.service.approve(DEV, ANA, {}, TODAY)).rejects.toMatchObject({ response: { code: 'WRONG_STATUS' } });
    await expect(w.service.decline(DEV, ANA, {})).rejects.toMatchObject({ response: { code: 'WRONG_STATUS' } });
  });

  it('approves with an end date, shown to the creator', async () => {
    const w = world();
    await w.service.apply(ANA, application);
    expect(await w.service.approve(DEV, ANA, { plusUntil: '2027-03-31' }, TODAY)).toMatchObject({ status: 'approved', plusUntil: '2027-03-31' });
    expect(w.grants.get(ANA)).toEqual({ active: true, until: '2027-03-31' });
    expect((await w.service.list(DEV, '2027-04-01'))[0].plus).toMatchObject({ active: false, until: '2027-03-31' });
  });

  it('declines with a reason the applicant sees, and grants nothing', async () => {
    const w = world();
    await w.service.apply(ANA, application);
    expect(await w.service.decline(DEV, ANA, { reason: ' Not a fit for now. ' })).toMatchObject({ status: 'declined', reason: 'Not a fit for now.' });
    expect(w.grants.size).toBe(0);
    expect(w.reminders.at(-1)).toEqual({ type: 'creatorProgram', recipientId: ANA, targetId: 'declined' });
    await expect(w.service.revoke(DEV, ANA, {})).rejects.toMatchObject({ response: { code: 'WRONG_STATUS' } });
    await expect(w.service.approve(DEV, BEN, {}, TODAY)).rejects.toMatchObject({ response: { code: 'NO_APPLICATION' } });
  });

  it('revokes an approved creator: Plus ends, the reason is shown, and the list sorts pending first', async () => {
    const w = world();
    await w.service.apply(ANA, application);
    await w.service.approve(DEV, ANA, {}, TODAY);
    await w.service.apply(BEN, { ...application, handles: { youtube: 'benlifts' } });
    expect((await w.service.list(DEV, TODAY)).map((row) => [row.userId, row.status])).toEqual([[BEN, 'pending'], [ANA, 'approved']]);
    expect(await w.service.revoke(DEV, ANA, { reason: 'The program ended.' })).toMatchObject({ status: 'revoked', reason: 'The program ended.' });
    expect(w.grants.get(ANA)).toBeNull();
    expect(w.reminders.at(-1)).toEqual({ type: 'creatorProgram', recipientId: ANA, targetId: 'revoked' });
    await expect(w.service.revoke(DEV, ANA, {})).rejects.toMatchObject({ response: { code: 'WRONG_STATUS' } });
    expect((await w.service.list(DEV, TODAY)).find((row) => row.userId === ANA)?.plus).toBeUndefined();
  });

  it('links only a decided-on creator to Trybe, and reads figures only once linked', async () => {
    const calls: string[] = [];
    const figures = { startDate: '2026-11-08', endDate: '2026-12-07', earningsCents: 1500, trybeConversions: 3, trybeGmvCents: 3597, newSubmissions: 2 };
    const w = world({
      creators: async () => ({ ok: true, body: [{ id: TRYBE_ID, name: 'Ana', joinedAt: '2026-10-01T00:00:00Z' }] }),
      performance: async (id: string, start: string, end: string) => {
        calls.push(`${id} ${start} ${end}`);
        return { ok: true, body: { creator: { id, name: 'Ana', joinedAt: '2026-10-01T00:00:00Z' }, figures } };
      },
    });
    await w.service.apply(ANA, application);
    await expect(w.service.link(DEV, ANA, TRYBE_ID)).rejects.toMatchObject({ response: { code: 'WRONG_STATUS' } });
    await w.service.approve(DEV, ANA, {}, TODAY);
    expect(await w.service.performance(DEV, ANA, TODAY)).toEqual({ unavailable: 'not_linked' });
    expect(await w.service.trybeCreators(DEV)).toEqual({ creators: [{ id: TRYBE_ID, name: 'Ana' }] });
    expect(await w.service.link(DEV, ANA, TRYBE_ID)).toEqual({ trybeCreatorId: TRYBE_ID });
    const performance = await w.service.performance(DEV, ANA, TODAY);
    expect(performance).toMatchObject({ last30: figures, sinceJoined: figures, creator: { id: TRYBE_ID } });
    expect(calls).toEqual([`${TRYBE_ID} 2026-11-08 2026-12-07`, `${TRYBE_ID} 2026-10-01 2026-12-07`]);
    expect(await w.service.link(DEV, ANA, null)).toEqual({});
  });

  it('says why Trybe figures are unavailable', async () => {
    const w = world({ creators: async () => ({ ok: false, reason: 'key_missing' }), performance: async () => ({ ok: false, reason: 'rate_limited' }) });
    await w.service.apply(ANA, application);
    await w.service.approve(DEV, ANA, {}, TODAY);
    await w.service.link(DEV, ANA, TRYBE_ID);
    expect(await w.service.trybeCreators(DEV)).toEqual({ creators: [], unavailable: 'key_missing' });
    expect(await w.service.performance(DEV, ANA, TODAY)).toEqual({ unavailable: 'rate_limited' });
  });

  it('cleans a handle', () => {
    expect(cleanHandle(' @@ana ')).toBe('ana');
    expect(cleanHandle(' @ ')).toBeUndefined();
  });
});
