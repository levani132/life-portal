import { ForbiddenException } from '@nestjs/common';
import { Types } from 'mongoose';
import { FakeModel } from '../training/fake-model.testing';
import { VerificationService } from './verification.module';

const DEV = new Types.ObjectId().toHexString();
const ANA = new Types.ObjectId().toHexString();
const TODAY = '2026-12-01';

function world() {
  const rows = new FakeModel();
  const plus = new Set<string>([ANA]);
  const profiles = new Map<string, { displayName: string; username: string; verified: boolean }>([[ANA, { displayName: 'Ana K', username: 'ana', verified: false }]]);
  const social = {
    verificationFacts: async (ids: string[]) => new Map(ids.flatMap((id) => (profiles.has(id) ? [[id, profiles.get(id)!] as const] : []))),
    setVerified: async (id: string, verified: boolean) => {
      const profile = profiles.get(id);
      if (profile) profile.verified = verified;
    },
  };
  const ai = { tierOf: async (id: string) => (plus.has(id) ? 'plus' : 'free') };
  const access = {
    requireDeveloper: (id: string) => {
      if (id !== DEV) throw new ForbiddenException('Developer access required.');
    },
  };
  const service = new VerificationService(rows as never, social as never, ai as never, access as never);
  return { service, rows, plus, profiles };
}

const ask = { name: 'Ana Kapanadze', links: ['https://ana.example/about', 'https://ana.example/about'], note: ' My site links to my profile. ' };

describe('VerificationService (LP-90)', () => {
  it('takes a request only from a person on Plus, one at a time', async () => {
    const w = world();
    w.plus.delete(ANA);
    expect(await w.service.mine(ANA, TODAY)).toEqual({ status: 'none', plus: false });
    await expect(w.service.request(ANA, ask, TODAY)).rejects.toMatchObject({ response: { code: 'PLUS_NEEDED' } });
    w.plus.add(ANA);
    expect(await w.service.request(ANA, ask, TODAY)).toEqual({ status: 'pending', plus: true, name: 'Ana Kapanadze', links: ['https://ana.example/about'], note: 'My site links to my profile.' });
    await expect(w.service.request(ANA, ask, TODAY)).rejects.toMatchObject({ response: { code: 'ALREADY_ASKED' } });
  });

  it('lets only the owner review, and approving sets the mark on the profile', async () => {
    const w = world();
    await w.service.request(ANA, ask, TODAY);
    await expect(w.service.pending(ANA)).rejects.toThrow(ForbiddenException);
    await expect(w.service.decide(ANA, ANA, { approve: true })).rejects.toThrow(ForbiddenException);
    expect(await w.service.pending(DEV)).toMatchObject([{ userId: ANA, displayName: 'Ana K', username: 'ana', name: 'Ana Kapanadze', links: ['https://ana.example/about'] }]);
    expect(await w.service.decide(DEV, ANA, { approve: true })).toEqual({ status: 'approved' });
    expect(w.profiles.get(ANA)!.verified).toBe(true);
    expect((await w.service.mine(ANA, TODAY)).status).toBe('approved');
    expect(await w.service.pending(DEV)).toEqual([]);
    // Nothing waiting any more: a second decision finds no request.
    await expect(w.service.decide(DEV, ANA, { approve: false })).rejects.toMatchObject({ response: { code: 'NO_REQUEST' } });
  });

  it('tells a declined person why, and lets them ask again', async () => {
    const w = world();
    await w.service.request(ANA, ask, TODAY);
    await w.service.decide(DEV, ANA, { approve: false, reason: ' The link does not mention this account. ' });
    expect(w.profiles.get(ANA)!.verified).toBe(false);
    expect(await w.service.mine(ANA, TODAY)).toMatchObject({ status: 'declined', reason: 'The link does not mention this account.' });
    expect((await w.service.request(ANA, { name: 'Ana Kapanadze', links: ['https://ana.example/me'] }, TODAY)).status).toBe('pending');
    expect((await w.service.mine(ANA, TODAY)).reason).toBeUndefined();
  });

  it('reports a mark lost to a changed name as lapsed, and lets the person or the owner remove it', async () => {
    const w = world();
    await w.service.request(ANA, ask, TODAY);
    await w.service.decide(DEV, ANA, { approve: true });
    // The profile's update drops `verified` when the display name changes.
    w.profiles.get(ANA)!.verified = false;
    expect((await w.service.mine(ANA, TODAY)).status).toBe('lapsed');
    expect((await w.service.request(ANA, ask, TODAY)).status).toBe('pending');
    await w.service.decide(DEV, ANA, { approve: true });
    await w.service.revoke(DEV, ANA);
    expect(w.profiles.get(ANA)!.verified).toBe(false);
    expect((await w.service.mine(ANA, TODAY)).status).toBe('declined');
    expect(await w.service.withdraw(ANA, TODAY)).toEqual({ status: 'none', plus: true });
  });
});
