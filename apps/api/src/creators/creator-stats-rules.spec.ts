import type { CreatorStatsDetail } from '@life-portal/shared-types';
import { emptyFunnel, funnelsByCode, myCreatorStats, ownSubmissions, retainedAt, sumFunnels, sumMoney, type FunnelAccount, type FunnelPayment } from './creator-stats-rules';

const now = new Date('2026-12-11T12:00:00Z');
const pay = (paidAt: string, over: Partial<FunnelPayment> = {}): FunnelPayment => ({ paidAt, amountCents: 1199, refundedCents: 0, currency: 'USD', ...over });
const account = (over: Partial<FunnelAccount> = {}): FunnelAccount => ({ code: 'AnaVid01', trial: false, yearly: false, payments: [], ...over });

describe('creator performance (LP-332)', () => {
  it('counts visits, sign-ups, trials and paying per code, never a person', () => {
    const funnels = funnelsByCode(
      [
        account({ trial: true, payments: [pay('2026-11-01T00:00:00Z')] }),
        account({ trial: true }),
        account(),
        account({ code: 'AnaVid02', payments: [pay('2026-11-01T00:00:00Z', { refundedCents: 1199 })] }),
      ],
      { AnaVid01: 40, Unseen01: 3 },
      now,
    );
    expect(funnels['AnaVid01']).toMatchObject({ visits: 40, signups: 3, trials: 2, paying: 1, revenue: [{ currency: 'USD', cents: 1199 }] });
    // Refunded in full: a sign-up, not paying, no revenue.
    expect(funnels['AnaVid02']).toMatchObject({ visits: 0, signups: 1, paying: 0, revenue: [] });
    expect(funnels['Unseen01']).toEqual({ ...emptyFunnel(), visits: 3 });
  });

  it('keeps revenue per currency, less refunds', () => {
    const funnels = funnelsByCode(
      [account({ payments: [pay('2026-11-01T00:00:00Z', { refundedCents: 200 }), pay('2026-12-01T00:00:00Z', { currency: 'EUR', amountCents: 999 })] })],
      {},
      now,
    );
    expect(funnels['AnaVid01'].revenue).toEqual([
      { currency: 'EUR', cents: 999 },
      { currency: 'USD', cents: 999 },
    ]);
  });

  it('counts month 2 only once it was due, with a few days of grace either side', () => {
    const first = '2026-10-01T00:00:00Z';
    // Month 2 is due 2026-11-01; counted from 2026-11-04.
    expect(retainedAt(account({ payments: [pay(first)] }), 2, new Date('2026-11-03T23:59:59Z'))).toBeUndefined();
    expect(retainedAt(account({ payments: [pay(first)] }), 2, new Date('2026-11-04T00:00:00Z'))).toBe(false);
    expect(retainedAt(account({ payments: [pay(first), pay('2026-10-29T00:00:00Z')] }), 2, now)).toBe(true);
    expect(retainedAt(account({ payments: [pay(first), pay('2026-10-28T23:59:59Z')] }), 2, now)).toBe(false);
    // Month 3 is due 2026-12-01.
    expect(retainedAt(account({ payments: [pay(first), pay('2026-11-01T00:00:00Z')] }), 3, now)).toBe(false);
    expect(retainedAt(account({ payments: [pay(first), pay('2026-11-01T00:00:00Z'), pay('2026-12-01T00:00:00Z')] }), 3, now)).toBe(true);
  });

  it('counts a yearly payer as retained, and a refunded renewal as not', () => {
    expect(retainedAt(account({ yearly: true, payments: [pay('2026-09-01T00:00:00Z', { amountCents: 9999 })] }), 3, now)).toBe(true);
    expect(retainedAt(account({ payments: [pay('2026-10-01T00:00:00Z'), pay('2026-11-01T00:00:00Z', { refundedCents: 1199 })] }), 2, now)).toBe(false);
    expect(retainedAt(account(), 2, now)).toBeUndefined();
  });

  it('puts retention in the funnel as eligible and retained', () => {
    const funnels = funnelsByCode(
      [
        account({ payments: [pay('2026-09-01T00:00:00Z'), pay('2026-10-01T00:00:00Z'), pay('2026-11-01T00:00:00Z')] }),
        account({ payments: [pay('2026-09-01T00:00:00Z'), pay('2026-10-01T00:00:00Z')] }),
        account({ payments: [pay('2026-09-01T00:00:00Z')] }),
        account({ payments: [pay('2026-12-01T00:00:00Z')] }), // too new for either month
      ],
      {},
      now,
    );
    expect(funnels['AnaVid01'].month2).toEqual({ eligible: 3, retained: 2 });
    expect(funnels['AnaVid01'].month3).toEqual({ eligible: 3, retained: 1 });
  });

  it('sums a creator’s codes, currencies kept apart', () => {
    const a = { ...emptyFunnel(), visits: 10, signups: 2, trials: 1, paying: 1, revenue: [{ currency: 'USD', cents: 100 }], month2: { eligible: 1, retained: 1 } };
    const b = { ...emptyFunnel(), visits: 5, signups: 1, revenue: [{ currency: 'EUR', cents: 50 }, { currency: 'USD', cents: 20 }] };
    expect(sumFunnels([a, b])).toEqual({
      visits: 15,
      signups: 3,
      trials: 1,
      paying: 1,
      revenue: [
        { currency: 'EUR', cents: 50 },
        { currency: 'USD', cents: 120 },
      ],
      month2: { eligible: 1, retained: 1 },
      month3: { eligible: 0, retained: 0 },
    });
    expect(sumMoney([[{ currency: 'USD', cents: 5 }], [{ currency: 'USD', cents: -5 }]])).toEqual([]);
  });
});

describe("a creator's own page (LP-343)", () => {
  it('keeps only their own submissions, the first per code', () => {
    const ana = { id: 'creator_ana', name: 'Ana' };
    const ben = { id: 'creator_ben', name: 'Ben' };
    const mine = ownSubmissions(
      [
        { code: 'AnaVid01', creator: ana, title: 'first' },
        { code: 'BenVid01', creator: ben, title: 'his' },
        { code: 'AnaVid01', creator: ana, title: 'again' },
        { code: 'AnaVid02', creator: ana, title: 'second' },
        // A code Trybe lists under someone else never becomes hers, even when she has it too.
        { code: 'AnaVid02', creator: ben, title: 'clash' },
      ],
      'creator_ana',
    );
    expect([...mine.keys()]).toEqual(['AnaVid01', 'AnaVid02']);
    expect(mine.get('AnaVid01')?.title).toBe('first');
    expect(mine.get('AnaVid02')?.title).toBe('second');
    expect(ownSubmissions([{ code: 'BenVid01', creator: ben }], 'creator_ana').size).toBe(0);
  });

  it('narrows the developer view to counts, bonuses and Trybe credit: no revenue, retention or views', () => {
    const funnel = { ...emptyFunnel(), visits: 9, signups: 3, trials: 2, paying: 1, revenue: [{ currency: 'USD', cents: 1199 }], month2: { eligible: 1, retained: 1 } };
    const detail: CreatorStatsDetail = {
      creator: { id: 'creator_ana', name: 'Ana' },
      funnel,
      bonus: { owed: [{ currency: 'GEL', cents: 600 }], waiting: [{ currency: 'USD', cents: 240 }], sent: [{ currency: 'USD', cents: 480 }] },
      trybe: { start: '2026-06-01', end: '2026-12-11', earningsCents: 500, trybeConversions: 2, trybeGmvCents: 2398 },
      history: [{ id: 'b1', creatorId: 'creator_ana', creatorName: 'Ana', period: '2026-11', currency: 'USD', amountCents: 480, payments: 2, sentAt: '2026-11-03T10:00:00.000Z', heldWhy: 'gmv' }],
      submissions: [{ code: 'AnaVid01', videoUrl: 'https://example.com/v/1', views: 1000, status: 'approved', thumbnailUrl: 'https://cdn.jointrybe.com/t.jpg', firstLine: 'Hi.', funnel }],
      uncoded: [{ id: 'cmxj7q18000040wi0jlu4d9rm', title: 'Leg day' }],
      codesPartial: true,
    };
    const out = myCreatorStats(detail, 2000);
    expect(out).toEqual({
      linked: true,
      totals: { visits: 9, signups: 3, trials: 2, paying: 1 },
      videos: [
        { code: 'AnaVid01', shareUrl: 'https://lifeportal.one/join?trybe=AnaVid01', videoUrl: 'https://example.com/v/1', thumbnailUrl: 'https://cdn.jointrybe.com/t.jpg', firstLine: 'Hi.', counts: { visits: 9, signups: 3, trials: 2, paying: 1 } },
        // LP-345: no code yet: no link, no counts, and not its Trybe id.
        { title: 'Leg day', counts: { visits: 0, signups: 0, trials: 0, paying: 0 } },
      ],
      bonuses: { sent: [{ date: '2026-11-03', currency: 'USD', amountCents: 480 }], owed: [{ currency: 'GEL', cents: 600 }], waiting: [{ currency: 'USD', cents: 240 }] },
      trybe: { start: '2026-06-01', end: '2026-12-11', earningsCents: 500, conversions: 2 },
      rateBp: 2000,
      partial: true,
    });
    const text = JSON.stringify(out);
    for (const hidden of ['revenue', 'month2', 'views', 'heldWhy', 'payments', 'Gmv', 'creatorName', 'cmxj7q18']) expect(text).not.toContain(hidden);
  });

  it("says when Trybe's own figures could not be read, without a zero", () => {
    const detail: CreatorStatsDetail = { creator: { id: 'c', name: '' }, funnel: emptyFunnel(), bonus: { owed: [], waiting: [], sent: [] }, trybe: { unavailable: 'rate_limited' }, history: [], submissions: [] };
    const out = myCreatorStats(detail, 2000, 'error');
    expect(out).toMatchObject({ trybe: { unavailable: 'rate_limited' }, unavailable: 'error' });
    expect(out.linked && out.trybe.earningsCents).toBeUndefined();
  });
});
