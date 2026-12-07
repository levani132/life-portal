import { subscriptionEvents } from './subscription-events';

describe('subscription events (spec 059)', () => {
  it('a trial, its first payment, a renewal, a cancellation and the end', () => {
    expect(subscriptionEvents(undefined, { paid: true, trial: true, until: '2027-01-08' })).toEqual(['trial']);
    expect(subscriptionEvents({ paid: true, trial: true, until: '2027-01-08' }, { paid: true, trial: false, until: '2027-02-08' })).toEqual(['paid']);
    expect(subscriptionEvents({ paid: true, trial: false, until: '2027-02-08' }, { paid: true, trial: false, until: '2027-03-08' })).toEqual(['renewal']);
    expect(subscriptionEvents({ paid: true, trial: false, until: '2027-03-08' }, { paid: true, trial: false, until: '2027-03-08', endsAtPeriodEnd: true })).toEqual(['cancelled']);
    expect(subscriptionEvents({ paid: true, trial: false, until: '2027-03-08', endsAtPeriodEnd: true }, { paid: false, trial: false, until: '2027-03-08' })).toEqual(['ended']);
  });

  it('paid straight away, and the same reading twice is nothing', () => {
    expect(subscriptionEvents(undefined, { paid: true, trial: false, until: '2027-02-08' })).toEqual(['paid']);
    const same = { paid: true, trial: false, until: '2027-02-08' };
    expect(subscriptionEvents(same, same)).toEqual([]);
    expect(subscriptionEvents(undefined, { paid: false, trial: false })).toEqual([]);
  });
});
