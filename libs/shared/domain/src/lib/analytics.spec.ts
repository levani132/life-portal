import { activatedAccounts, analyticsReport, mondayOf, type AnalyticsInput } from './analytics';

const base: AnalyticsInput = { from: '2026-12-01', to: '2026-12-07', today: '2026-12-07', accounts: [], activity: [], counts: [], events: [], paidNow: [], rows: [] };

describe('analytics (spec 059)', () => {
  it('counts the funnel, with activation as food or training on 3 of the first 7 days', () => {
    const accounts = [
      { userId: 'a', day: '2026-12-01', arrival: { group: 'paid' as const, source: 'meta', campaign: 'hook-a' } },
      { userId: 'b', day: '2026-12-02', arrival: { group: 'search' as const } },
      { userId: 'c', day: '2026-12-03' },
    ];
    const activity = [
      { userId: 'a', day: '2026-12-01', kind: 'food' as const },
      { userId: 'a', day: '2026-12-02', kind: 'training' as const },
      { userId: 'a', day: '2026-12-04', kind: 'food' as const },
      { userId: 'b', day: '2026-12-02', kind: 'post' as const },
      { userId: 'b', day: '2026-12-03', kind: 'post' as const },
      { userId: 'b', day: '2026-12-04', kind: 'social' as const },
    ];
    expect([...activatedAccounts(accounts, activity)]).toEqual(['a']);
    const report = analyticsReport({
      ...base,
      accounts,
      activity,
      counts: [
        { day: '2026-12-01', metric: 'visit', key: 'home', count: 40 },
        { day: '2026-12-01', metric: 'visit', key: 'register', count: 10 },
        { day: '2026-12-01', metric: 'codeSent', key: 'new', count: 4 },
        { day: '2026-12-01', metric: 'source', key: 'paid', count: 30 },
        { day: '2026-12-01', metric: 'campaign', key: 'meta|hook-a', count: 30 },
      ],
      events: [
        { day: '2026-12-02', kind: 'trial', provider: 'apple', group: 'paid', campaign: 'meta|hook-a' },
        { day: '2026-12-06', kind: 'paid', provider: 'apple', interval: 'month', currency: 'usd', amountCents: 1199, group: 'paid', campaign: 'meta|hook-a' },
      ],
    });
    expect(report.funnel).toEqual({ visits: 50, signupViews: 10, codesSent: 4, accounts: 3, activated: 1, trials: 1, paid: 1 });
    expect(report.channels.find((row) => row.key === 'paid')).toEqual({ key: 'paid', visits: 30, accounts: 1, activated: 1, trials: 1, paid: 1, revenueCents: { usd: 1199 } });
    expect(report.channels.find((row) => row.key === 'unknown')).toMatchObject({ accounts: 1 });
    expect(report.campaigns).toEqual([{ key: 'meta|hook-a', visits: 30, accounts: 1, activated: 1, trials: 1, paid: 1, revenueCents: { usd: 1199 } }]);
    expect(report.subscriptions.totals).toMatchObject({ trial: 1, paid: 1 });
    expect(report.revenue.totalCents).toEqual({ usd: 1199 });
  });

  it('works out monthly recurring revenue, a yearly plan as a twelfth, trials not counted', () => {
    const report = analyticsReport({
      ...base,
      paidNow: [
        { provider: 'paddle', interval: 'month', currency: 'usd', trial: false, priceCents: 1199 },
        { provider: 'paddle', interval: 'month', currency: 'usd', trial: false, priceCents: 1199 },
        { provider: 'paddle', interval: 'month', currency: 'usd', trial: false, priceCents: 1199 },
        { provider: 'apple', interval: 'year', currency: 'usd', trial: false, priceCents: 7999 },
        { provider: 'apple', interval: 'month', currency: 'usd', trial: true, priceCents: 1199 },
      ],
    });
    expect(report.revenue).toMatchObject({ mrrCents: { usd: 3 * 1199 + 667 }, payingNow: 4, trialsNow: 1 });
  });

  it('gives retention per sign-up week, blank where a cohort is too young', () => {
    const accounts = [
      { userId: 'a', day: '2026-11-02' },
      { userId: 'b', day: '2026-11-02' },
    ];
    const activity = [
      { userId: 'a', day: '2026-11-03', kind: 'food' as const },
      { userId: 'a', day: '2026-11-10', kind: 'food' as const },
      { userId: 'b', day: '2026-11-03', kind: 'food' as const },
    ];
    const [row] = analyticsReport({ ...base, from: '2026-11-01', to: '2026-11-30', today: '2026-11-25', accounts, activity }).retention;
    expect(row).toEqual({ week: '2026-11-02', size: 2, d1: 1, d7: 0.5, d14: 0, d30: null });
    expect(mondayOf('2026-11-08')).toBe('2026-11-02');
  });
});
