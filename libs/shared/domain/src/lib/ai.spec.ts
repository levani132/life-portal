import { effectiveTier, monthShare, netRevenueCents, nextMonthStart, offerTrialNow, trialEnd, usageWarning } from './ai';

describe('AI tiers and allowances (spec 053)', () => {
  it('works out the tier on a day: Plus wins, then a current trial, else Free', () => {
    expect(effectiveTier(undefined, '2026-12-01')).toBe('free');
    expect(effectiveTier({ trialStartedOn: '2026-12-01', trialUntil: '2026-12-07' }, '2026-12-07')).toBe('trial');
    expect(effectiveTier({ trialStartedOn: '2026-12-01', trialUntil: '2026-12-07' }, '2026-12-08')).toBe('free');
    expect(effectiveTier({ plus: { source: 'stripe', active: true }, trialUntil: '2026-12-07' }, '2026-12-03')).toBe('plus');
    expect(effectiveTier({ plus: { source: 'comp', until: '2026-12-31', active: true } }, '2027-01-01')).toBe('free');
    expect(effectiveTier({ plus: { source: 'stripe', active: false } }, '2026-12-01')).toBe('free');
  });

  it('ends a 7-day trial on its seventh day, across a month end', () => {
    expect(trialEnd('2026-11-28', 7)).toBe('2026-12-04');
  });

  it('offers the free week gently: never used, three times at most, three weeks apart', () => {
    expect(offerTrialNow(undefined, '2026-12-01')).toBe(true);
    expect(offerTrialNow({ trialOffers: 1, lastTrialOfferOn: '2026-12-01' }, '2026-12-15')).toBe(false);
    expect(offerTrialNow({ trialOffers: 1, lastTrialOfferOn: '2026-12-01' }, '2026-12-22')).toBe(true);
    expect(offerTrialNow({ trialOffers: 3, lastTrialOfferOn: '2026-01-01' }, '2026-12-22')).toBe(false);
    expect(offerTrialNow({ trialStartedOn: '2026-11-01', trialUntil: '2026-11-07' }, '2026-12-22')).toBe(false);
    expect(offerTrialNow({ plus: { source: 'comp', active: true } }, '2026-12-22')).toBe(false);
  });

  it('measures the month and its end', () => {
    expect(monthShare('2026-11-15')).toBe(0.5);
    expect(nextMonthStart('2026-12-31')).toBe('2027-01-01');
  });

  it('warns on pace only when ahead of the month, and at 90% and 100% once each', () => {
    // 70% used halfway through the month: on pace to run out.
    expect(usageWarning(0.7, '2026-11-15', {})).toBe('pace');
    // 70% by the 22nd of 30: fine.
    expect(usageWarning(0.7, '2026-11-22', {})).toBeNull();
    // Under half used: never a pace warning.
    expect(usageWarning(0.4, '2026-11-03', {})).toBeNull();
    expect(usageWarning(0.7, '2026-11-15', { pace: true })).toBeNull();
    expect(usageWarning(0.92, '2026-11-29', { pace: true })).toBe('p90');
    expect(usageWarning(0.95, '2026-11-29', { p90: true })).toBeNull();
    expect(usageWarning(1, '2026-11-29', { p90: true })).toBe('p100');
    expect(usageWarning(1.2, '2026-11-29', { p90: true, p100: true })).toBeNull();
  });

  it('estimates what a payment leaves after fees', () => {
    expect(netRevenueCents(500, 'stripe')).toBe(456);
    expect(netRevenueCents(500, 'paddle')).toBe(425);
    expect(netRevenueCents(500, 'apple')).toBe(425);
    expect(netRevenueCents(500, 'comp')).toBe(0);
  });
});
