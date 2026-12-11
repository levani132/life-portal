import { currentPlus, effectiveTier, flaggedPhotoDays, monthShare, photoDayStop, photoRate, withinAllowance, netRevenueCents, nextMonthStart, offerTrialNow, trialEnd, usageWarning } from './ai';

describe('AI tiers and allowances (spec 053)', () => {
  it('works out the tier on a day: Plus wins, then a current trial, else Free', () => {
    expect(effectiveTier(undefined, '2026-12-01')).toBe('free');
    expect(effectiveTier({ trialStartedOn: '2026-12-01', trialUntil: '2026-12-07' }, '2026-12-07')).toBe('trial');
    expect(effectiveTier({ trialStartedOn: '2026-12-01', trialUntil: '2026-12-07' }, '2026-12-08')).toBe('free');
    expect(effectiveTier({ plus: { source: 'stripe', active: true }, trialUntil: '2026-12-07' }, '2026-12-03')).toBe('plus');
    expect(effectiveTier({ plus: { source: 'comp', until: '2026-12-31', active: true } }, '2027-01-01')).toBe('free');
    expect(effectiveTier({ plus: { source: 'stripe', active: false } }, '2026-12-01')).toBe('free');
  });

  it('LP-279: honours a creator grant exactly like a paid Plus, to its last day, beside payments', () => {
    const creator = { plusSources: { creator: { active: true } } };
    expect(effectiveTier(creator, '2026-12-08')).toBe('plus');
    expect(currentPlus(creator, '2026-12-08')).toEqual({ source: 'creator', active: true });
    const ending = { plusSources: { creator: { active: true, until: '2026-12-31' } } };
    expect(effectiveTier(ending, '2026-12-31')).toBe('plus');
    expect(effectiveTier(ending, '2027-01-01')).toBe('free');
    // Revoked: the grant is gone, and Plus a payment gives is untouched by it (and the other way round).
    expect(effectiveTier({ plusSources: {} }, '2026-12-08')).toBe('free');
    const both = { plusSources: { creator: { active: true, until: '2026-12-31' }, paddle: { active: true, until: '2027-02-01' } } };
    expect(currentPlus(both, '2026-12-08')).toEqual({ source: 'paddle', active: true, until: '2027-02-01' });
    expect(currentPlus({ plusSources: { creator: { active: true }, paddle: { active: false, until: '2026-12-01' } } }, '2026-12-08')).toEqual({ source: 'creator', active: true });
    expect(netRevenueCents(1199, 'creator')).toBe(0);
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

describe('Plus from every source (LP-247)', () => {
  const TODAY = '2026-12-07';
  it('stays on while any source is current, whichever ended first', () => {
    // Paid on the web to 1 January, then bought in the app; the app's ended.
    const webThenStore = { plusSources: { paddle: { active: true, until: '2027-01-01' }, apple: { active: false, until: '2026-12-06' } } };
    expect(currentPlus(webThenStore, TODAY)).toEqual({ source: 'paddle', active: true, until: '2027-01-01' });
    // The other way: the app's renews, the web one was refunded.
    const storeThenWeb = { plusSources: { apple: { active: true, until: '2027-01-06' }, paddle: { active: false, until: '2027-01-01' } } };
    expect(currentPlus(storeThenWeb, TODAY)).toEqual({ source: 'apple', active: true, until: '2027-01-06' });
    expect(effectiveTier(storeThenWeb, TODAY)).toBe('plus');
  });

  it('shows the longest-lasting source, a gift with no end first', () => {
    expect(currentPlus({ plusSources: { paddle: { active: true, until: '2027-01-01' }, apple: { active: true, until: '2027-02-01' } } }, TODAY)?.source).toBe('apple');
    expect(currentPlus({ plusSources: { paddle: { active: true, until: '2027-01-01' }, comp: { active: true } } }, TODAY)).toEqual({ source: 'comp', active: true });
  });

  it('ends only when every source has ended, and reports the last one', () => {
    const ended = { plusSources: { paddle: { active: true, until: '2026-12-01' }, apple: { active: false, until: '2026-12-05' } } };
    expect(currentPlus(ended, TODAY)).toEqual({ source: 'apple', active: false, until: '2026-12-05' });
    expect(effectiveTier(ended, TODAY)).toBe('free');
  });

  it('reads a row from before sources, and adds its single Plus to the sources', () => {
    expect(effectiveTier({ plus: { source: 'paddle', active: true, until: '2027-01-01' } }, TODAY)).toBe('plus');
    expect(currentPlus({ plus: { source: 'apple', active: false, until: '2026-12-06' }, plusSources: { paddle: { active: true, until: '2027-01-01' } } }, TODAY)?.source).toBe('paddle');
  });
});


describe('Meal photos with no allowance, a hidden hourly limit and a daily flag (LP-336)', () => {
  const HOUR = 3_600_000;
  const NOW = Date.UTC(2026, 11, 11, 12, 0, 0);
  it('allows ten in any rolling hour and refuses the eleventh until the oldest is an hour old', () => {
    const nine = Array.from({ length: 9 }, (_, index) => NOW - index * 60_000);
    expect(photoRate(nine, NOW, 10)).toEqual({ allowed: true });
    const ten = [...nine, NOW - 50 * 60_000];
    expect(photoRate(ten, NOW, 10)).toEqual({ allowed: false, retryAt: NOW - 50 * 60_000 + HOUR });
    // Exactly an hour old no longer counts; a millisecond younger still does.
    const oldest = NOW - 50 * 60_000;
    expect(photoRate(ten, oldest + HOUR, 10)).toEqual({ allowed: true });
    expect(photoRate(ten, oldest + HOUR - 1, 10).allowed).toBe(false);
  });

  it('works out the retry time from the photo that must age out, not the oldest of many', () => {
    const twelve = Array.from({ length: 12 }, (_, index) => NOW - index * 5 * 60_000);
    // Three must age out: the third oldest, 45 minutes ago.
    expect(photoRate(twelve, NOW, 10)).toEqual({ allowed: false, retryAt: NOW - 45 * 60_000 + HOUR });
    expect(photoRate([], NOW, 1)).toEqual({ allowed: true });
    expect(photoRate([NOW - 2 * HOUR, NOW + 1000], NOW, 1)).toEqual({ allowed: true });
  });

  it('treats a null allowance as no limit and 0 as none', () => {
    expect(withinAllowance(10_000, null)).toBe(true);
    expect(withinAllowance(0, 0)).toBe(false);
    expect(withinAllowance(2, 3)).toBe(true);
    expect(withinAllowance(3, 3)).toBe(false);
  });

  it('lists the days that reached the daily stop, within the window, newest first', () => {
    const rows = [
      { userId: 'a', day: '2026-12-10', photos: 99 },
      { userId: 'b', day: '2026-12-10', photos: 100 },
      { userId: 'e', day: '2026-12-10', photos: 101 },
      { userId: 'c', day: '2026-11-10', photos: 500 },
      { userId: 'd', day: '2026-12-01', photos: 140 },
    ];
    expect(flaggedPhotoDays(rows, '2026-11-11', 100).map((row) => row.userId)).toEqual(['e', 'b', 'd']);
    // Measured against the setting, whatever it is.
    expect(flaggedPhotoDays(rows, '2026-11-11', 120).map((row) => row.userId)).toEqual(['d']);
    // Per row, when the stop depends on the account's tier (the trial's is 50).
    const tiered = [
      { userId: 't', tier: 'trial', day: '2026-12-10', photos: 50 },
      { userId: 'p', tier: 'plus', day: '2026-12-10', photos: 60 },
    ];
    expect(flaggedPhotoDays(tiered, '2026-11-11', (row) => (row.tier === 'trial' ? 50 : 100)).map((row) => row.userId)).toEqual(['t']);
  });

  it('stops photos for the day at the hidden stop: the 100th is read, the 101st waits for tomorrow', () => {
    // 99 read so far: the 100th is allowed.
    expect(photoDayStop(99, 100, '2026-12-11')).toEqual({ allowed: true });
    // 100 read: the 101st is refused until the person's next day, across a month and a year.
    expect(photoDayStop(100, 100, '2026-12-11')).toEqual({ allowed: false, retryAt: '2026-12-12' });
    expect(photoDayStop(250, 100, '2026-12-31')).toEqual({ allowed: false, retryAt: '2027-01-01' });
    expect(photoDayStop(0, 1, '2026-02-28')).toEqual({ allowed: true });
    expect(photoDayStop(1, 1, '2026-02-28')).toEqual({ allowed: false, retryAt: '2026-03-01' });
  });
});
