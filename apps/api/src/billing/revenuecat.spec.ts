import { storeCreditPurchases, storeState, type RevenueCatSubscriber } from './revenuecat';

const now = new Date('2026-12-10T12:00:00Z');
const subscriber = (subscription: Record<string, unknown>, entitlement: Record<string, unknown> = {}, productId = 'plus_monthly'): RevenueCatSubscriber => ({
  entitlements: { plus: { expires_date: '2027-01-10T12:00:00Z', product_identifier: productId, purchase_date: '2026-12-10T11:00:00Z', ...entitlement } },
  subscriptions: { [productId]: { expires_date: '2027-01-10T12:00:00Z', purchase_date: '2026-12-10T11:00:00Z', period_type: 'normal', store: 'app_store', is_sandbox: false, unsubscribe_detected_at: null, billing_issues_detected_at: null, ...subscription } },
});

describe('storeState (LP-71)', () => {
  it('is undefined without the entitlement, or when it came from somewhere other than a store', () => {
    expect(storeState(undefined, 'plus', now)).toBeUndefined();
    expect(storeState({ entitlements: {}, subscriptions: {} }, 'plus', now)).toBeUndefined();
    expect(storeState(subscriber({}), 'other', now)).toBeUndefined();
    expect(storeState(subscriber({ store: 'promotional' }), 'plus', now)).toBeUndefined();
    expect(storeState(subscriber({ store: 'stripe' }), 'plus', now)).toBeUndefined();
  });

  it('reads an App Store subscription that renews', () => {
    expect(storeState(subscriber({}), 'plus', now)).toEqual({ store: 'apple', productId: 'plus_monthly', paid: true, status: 'active', until: '2027-01-10', endsAtPeriodEnd: false, interval: 'month', sandbox: false });
  });

  it('reads Google Play, a yearly product and the sandbox', () => {
    const state = storeState(subscriber({ store: 'play_store', is_sandbox: true }, {}, 'plus_yearly:yearly'), 'plus', now);
    expect(state).toMatchObject({ store: 'google', interval: 'year', sandbox: true, paid: true });
  });

  it('marks the store’s free week, cancelled and billing problems', () => {
    expect(storeState(subscriber({ period_type: 'trial' }), 'plus', now)).toMatchObject({ status: 'trialing', trialStartedOn: '2026-12-10' });
    expect(storeState(subscriber({ unsubscribe_detected_at: '2026-12-10T11:30:00Z' }), 'plus', now)).toMatchObject({ paid: true, endsAtPeriodEnd: true });
    expect(storeState(subscriber({ billing_issues_detected_at: '2026-12-10T11:30:00Z' }), 'plus', now)).toMatchObject({ paid: true, status: 'past_due' });
  });

  it('ends Plus once it has expired, unless a grace period still runs', () => {
    const lapsed = { expires_date: '2026-12-09T12:00:00Z' };
    expect(storeState(subscriber(lapsed, lapsed), 'plus', now)).toMatchObject({ paid: false, status: 'expired', until: '2026-12-09' });
    const grace = storeState(subscriber({ ...lapsed, billing_issues_detected_at: '2026-12-09T12:00:00Z' }, { ...lapsed, grace_period_expires_date: '2026-12-25T12:00:00Z' }), 'plus', now);
    expect(grace).toMatchObject({ paid: true, status: 'past_due', until: '2026-12-25' });
  });

  it('ends Plus at once on a refund', () => {
    expect(storeState(subscriber({ refunded_at: '2026-12-10T11:50:00Z' }), 'plus', now)).toMatchObject({ paid: false, status: 'expired' });
  });
});

describe('storeCreditPurchases (spec 058)', () => {
  const packs = [{ id: 'credits-150', credits: 150, appleProductId: 'credits_150' }, { id: 'web-only', credits: 999 }];
  it('lists each App Store purchase of a pack once, with its day and whether it was refunded', () => {
    const subscriber = {
      non_subscriptions: {
        credits_150: [
          { id: 'rc1', store_transaction_id: '2000001', purchase_date: '2026-12-09T10:00:00Z', store: 'app_store', is_sandbox: true },
          { id: 'rc2', store_transaction_id: '2000002', purchase_date: '2026-12-10T10:00:00Z', store: 'app_store', refunded_at: '2026-12-10T11:00:00Z' },
          { id: 'rc3', purchase_date: '2026-12-10T10:00:00Z', store: 'stripe' },
        ],
        other_product: [{ id: 'x', store: 'app_store' }],
      },
    };
    expect(storeCreditPurchases(subscriber, packs, now)).toEqual([
      { purchaseId: '2000001', packId: 'credits-150', credits: 150, boughtOn: '2026-12-09', sandbox: true, refunded: false },
      { purchaseId: '2000002', packId: 'credits-150', credits: 150, boughtOn: '2026-12-10', sandbox: false, refunded: true },
    ]);
    expect(storeCreditPurchases(undefined, packs, now)).toEqual([]);
  });
});
