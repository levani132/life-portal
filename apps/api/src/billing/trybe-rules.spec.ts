import {
  addLaterClick,
  backoffMs,
  BONUS_PAYMENT_ID_PATTERN,
  codePaymentDecision,
  codePaymentId,
  cleanLaterClick,
  spanCovers,
  TRYBE_LATER_CLICKS_MAX,
  cleanTrybeClick,
  cleanTrybeCode,
  cleanTrybeVid,
  latestClick,
  fromMinor,
  orderDecision,
  paddlePayment,
  paddleRefund,
  revenueCatPayment,
  revenueCatRefund,
  sendOutcome,
  toMinor,
  TRYBE_MAX_ATTEMPTS,
  windowEnd,
  type PaymentFact,
} from './trybe-rules';

const now = new Date('2026-12-10T12:00:00Z');
const vid = '3f1c2a9e-7b4d-4c1e-9a2b-5d6e7f8a9b0c';
const payment = (over: Partial<PaymentFact> = {}): PaymentFact => ({ provider: 'paddle', orderId: 'txn_01', amountCents: 1199, currency: 'USD', orderTime: '2026-12-10T12:00:00.000Z', sandbox: false, plus: true, ...over });

describe('cleanTrybeVid (LP-287)', () => {
  it('keeps a visitor ID and drops anything else', () => {
    expect(cleanTrybeVid(vid)).toBe(vid);
    expect(cleanTrybeVid(`  ${vid} `)).toBe(vid);
    expect(cleanTrybeVid('vid_abc12345')).toBe('vid_abc12345');
    for (const bad of [undefined, null, 42, '', 'short', 'a'.repeat(101), 'has space inside', '<script>x</script>', '-starts-with-dash', 'émoji-ünicode-1']) {
      expect(cleanTrybeVid(bad)).toBeUndefined();
    }
  });
});

describe('orderDecision (LP-287)', () => {
  it('reports a Plus payment of an account that came with a visitor ID', () => {
    expect(orderDecision(payment(), vid, undefined)).toEqual({ send: true });
  });

  it('reports nothing without a visitor ID', () => {
    expect(orderDecision(payment(), undefined, undefined)).toEqual({ send: false, why: 'no-vid' });
    expect(orderDecision(payment(), 'not a vid', undefined)).toEqual({ send: false, why: 'no-vid' });
  });

  it('never reports a top-up, the sandbox or a free week at zero', () => {
    expect(orderDecision(payment({ plus: false }), vid, undefined)).toEqual({ send: false, why: 'not-plus' });
    expect(orderDecision(payment({ sandbox: true }), vid, undefined)).toEqual({ send: false, why: 'sandbox' });
    expect(orderDecision(payment({ amountCents: 0 }), vid, undefined)).toEqual({ send: false, why: 'nothing-paid' });
    expect(orderDecision(payment({ currency: 'usd' }), vid, undefined)).toEqual({ send: false, why: 'bad-currency' });
  });

  it('reports payments for 12 months from the first one, and none after', () => {
    const first = '2026-12-10T12:00:00.000Z';
    expect(windowEnd(first)).toBe('2027-12-10T12:00:00.000Z');
    expect(orderDecision(payment({ orderTime: '2027-11-10T12:00:00.000Z' }), vid, first)).toEqual({ send: true });
    expect(orderDecision(payment({ orderTime: '2027-12-10T11:59:59.000Z' }), vid, first)).toEqual({ send: true });
    expect(orderDecision(payment({ orderTime: '2027-12-10T12:00:00.000Z' }), vid, first)).toEqual({ send: false, why: 'window-closed' });
    expect(orderDecision(payment({ orderTime: '2028-01-10T12:00:00.000Z' }), vid, first)).toEqual({ send: false, why: 'window-closed' });
    // A late webhook for an earlier payment starts the window itself.
    expect(orderDecision(payment({ orderTime: '2026-11-01T12:00:00.000Z' }), vid, first)).toEqual({ send: true });
  });
});

describe('sendOutcome (LP-287)', () => {
  it('is done on a 2xx, and on a 409 for an order (Trybe already has it)', () => {
    expect(sendOutcome('order', 200, 1, now)).toEqual({ status: 'sent' });
    expect(sendOutcome('refund', 200, 1, now)).toEqual({ status: 'sent' });
    expect(sendOutcome('order', 409, 3, now)).toEqual({ status: 'sent' });
  });

  it('rejects a refund Trybe refuses as over the order, and anything it calls invalid', () => {
    expect(sendOutcome('refund', 409, 1, now)).toEqual({ status: 'rejected' });
    expect(sendOutcome('order', 400, 1, now)).toEqual({ status: 'rejected' });
    expect(sendOutcome('order', 404, 1, now)).toEqual({ status: 'rejected' });
  });

  it('stops everything on a bad key', () => {
    expect(sendOutcome('order', 403, 1, now)).toEqual({ status: 'bad-key' });
  });

  it('retries no answer, 5xx, 429 (after Retry-After) and a refund Trybe has no order for yet', () => {
    expect(sendOutcome('order', undefined, 1, now)).toEqual({ status: 'pending', nextAt: '2026-12-10T12:01:00.000Z' });
    expect(sendOutcome('order', 503, 3, now)).toEqual({ status: 'pending', nextAt: '2026-12-10T12:04:00.000Z' });
    expect(sendOutcome('order', 429, 1, now, 120)).toEqual({ status: 'pending', nextAt: '2026-12-10T12:02:00.000Z' });
    expect(sendOutcome('refund', 404, 2, now)).toEqual({ status: 'pending', nextAt: '2026-12-10T12:02:00.000Z' });
  });

  it('backs off to six hours at most, and gives up after the last try', () => {
    expect(backoffMs(1)).toBe(60_000);
    expect(backoffMs(20)).toBe(6 * 3_600_000);
    expect(sendOutcome('order', 500, TRYBE_MAX_ATTEMPTS, now)).toEqual({ status: 'failed' });
  });
});

describe('amounts (LP-287)', () => {
  it('turns decimal prices into minor units and back, per currency', () => {
    expect(toMinor(11.99, 'USD')).toBe(1199);
    expect(toMinor(-11.99, 'EUR')).toBe(1199);
    expect(toMinor(1500, 'JPY')).toBe(1500);
    expect(fromMinor(1199, 'USD')).toBe(11.99);
    expect(fromMinor(1500, 'JPY')).toBe(1500);
  });
});

describe('what the providers say (LP-287)', () => {
  const transaction = { id: 'txn_01', status: 'completed', subscription_id: 'sub_01', currency_code: 'EUR', billed_at: '2026-12-10T11:00:00Z', details: { totals: { total: '1199', grand_total: '1199' } } };

  it('reads a paid Paddle subscription transaction, and tells a top-up apart', () => {
    expect(paddlePayment(transaction, false, now)).toEqual({ provider: 'paddle', orderId: 'txn_01', amountCents: 1199, currency: 'EUR', orderTime: '2026-12-10T11:00:00.000Z', sandbox: false, plus: true });
    expect(paddlePayment({ ...transaction, subscription_id: null, custom_data: { kind: 'credits' } }, false, now)?.plus).toBe(false);
    expect(paddlePayment({ ...transaction, status: 'billed' }, false, now)).toBeUndefined();
    expect(paddlePayment(transaction, true, now)?.sandbox).toBe(true);
  });

  it('reads an approved Paddle refund or a chargeback, and nothing else', () => {
    const refund = { id: 'adj_01', action: 'refund', status: 'approved', transaction_id: 'txn_01', currency_code: 'EUR', totals: { total: '1199' } };
    expect(paddleRefund(refund)).toEqual({ orderId: 'txn_01', refundId: 'adj_01', amountCents: 1199, currency: 'EUR' });
    expect(paddleRefund({ ...refund, action: 'chargeback', status: 'pending_approval' })?.refundId).toBe('adj_01');
    expect(paddleRefund({ ...refund, status: 'pending_approval' })).toBeUndefined();
    expect(paddleRefund({ ...refund, action: 'credit' })).toBeUndefined();
  });

  it('reads an App Store purchase and renewal; a top-up is not Plus and a free trial pays nothing', () => {
    const event = { id: 'evt_01', type: 'INITIAL_PURCHASE', transaction_id: '2000000123', price_in_purchased_currency: 11.99, currency: 'usd', purchased_at_ms: Date.parse('2026-12-10T10:00:00Z'), environment: 'PRODUCTION' };
    expect(revenueCatPayment(event, 'apple', now)).toEqual({ provider: 'apple', orderId: '2000000123', amountCents: 1199, currency: 'USD', orderTime: '2026-12-10T10:00:00.000Z', sandbox: false, plus: true });
    expect(revenueCatPayment({ ...event, type: 'RENEWAL' }, 'apple', now)?.plus).toBe(true);
    expect(revenueCatPayment({ ...event, type: 'NON_RENEWING_PURCHASE' }, 'apple', now)?.plus).toBe(false);
    expect(revenueCatPayment({ ...event, price_in_purchased_currency: 0 }, 'apple', now)?.amountCents).toBe(0);
    expect(revenueCatPayment({ ...event, environment: 'SANDBOX' }, 'apple', now)?.sandbox).toBe(true);
    expect(revenueCatPayment({ ...event, type: 'EXPIRATION' }, 'apple', now)).toBeUndefined();
  });

  it('reads a store refund for an order we reported, the whole order when no price is given', () => {
    const order = { amountCents: 1199, currency: 'USD' };
    const event = { id: 'evt_02', type: 'CANCELLATION', cancel_reason: 'CUSTOMER_SUPPORT', transaction_id: '2000000123', price_in_purchased_currency: -11.99, currency: 'USD' };
    expect(revenueCatRefund(event, order)).toEqual({ orderId: '2000000123', refundId: 'evt_02', amountCents: 1199, currency: 'USD' });
    expect(revenueCatRefund({ ...event, price_in_purchased_currency: null }, order)?.amountCents).toBe(1199);
    expect(revenueCatRefund({ ...event, cancel_reason: 'UNSUBSCRIBE' }, order)).toBeUndefined();
    expect(revenueCatRefund(event, undefined)).toBeUndefined();
  });
});

describe('creator link codes and clicks (LP-331)', () => {
  it('keeps a link code and drops anything else', () => {
    expect(cleanTrybeCode('AbCd1234')).toBe('AbCd1234');
    expect(cleanTrybeCode(' x9_Y-z00 ')).toBe('x9_Y-z00');
    for (const bad of [undefined, null, 12345678, '', 'abc', 'a'.repeat(33), 'has space', '<b>code</b>', '-AbCd123', 'ünicode1', 'a/b/c/d']) {
      expect(cleanTrybeCode(bad)).toBeUndefined();
    }
  });

  it('keeps the click time, never after the account was made and never more than a year before', () => {
    expect(cleanTrybeClick('AbCd1234', '2026-12-09T08:00:00.000Z', now)).toEqual({ code: 'AbCd1234', clickedAt: '2026-12-09T08:00:00.000Z' });
    expect(cleanTrybeClick('AbCd1234', '2027-01-01T00:00:00.000Z', now)?.clickedAt).toBe(now.toISOString());
    expect(cleanTrybeClick('AbCd1234', '2020-01-01T00:00:00.000Z', now)?.clickedAt).toBe(new Date(now.getTime() - 366 * 86_400_000).toISOString());
    for (const bad of [undefined, 'yesterday', 42, 'x'.repeat(41)]) expect(cleanTrybeClick('AbCd1234', bad, now)?.clickedAt).toBe(now.toISOString());
    expect(cleanTrybeClick('no', '2026-12-09T08:00:00.000Z', now)).toBeUndefined();
    expect(cleanTrybeClick(undefined, '2026-12-09T08:00:00.000Z', now)).toBeUndefined();
  });

  it('keeps the latest click', () => {
    const early = { code: 'AbCd1234', clickedAt: '2026-12-01T00:00:00.000Z' };
    const late = { code: 'ZyXw9876', clickedAt: '2026-12-05T00:00:00.000Z' };
    expect(latestClick(early, late)).toBe(late);
    expect(latestClick(late, early)).toBe(late);
    expect(latestClick(undefined, early)).toBe(early);
    expect(latestClick(early, undefined)).toBe(early);
    expect(latestClick(undefined, undefined)).toBeUndefined();
  });
});

describe('later clicks (LP-333)', () => {
  const now = new Date('2026-12-11T12:00:00.000Z');
  const at = (iso: string) => ({ code: 'AnaVid01', clickedAt: iso });

  it('keeps a later click only when its code looks like one, never in the future or over a day back', () => {
    expect(cleanLaterClick('<x>', now.toISOString(), now)).toBeUndefined();
    expect(cleanLaterClick('AnaVid01', '2027-01-01T00:00:00Z', now)).toEqual(at(now.toISOString()));
    expect(cleanLaterClick('AnaVid01', '2026-12-01T00:00:00Z', now)).toEqual(at('2026-12-10T12:00:00.000Z'));
    expect(cleanLaterClick('AnaVid01', 'nonsense', now)).toEqual(at(now.toISOString()));
    expect(cleanLaterClick('AnaVid01', '2026-12-11T11:00:00.000Z', now)).toEqual(at('2026-12-11T11:00:00.000Z'));
  });

  it('merges clicks of one code whose 7-day windows touch, so the covered time stays exact', () => {
    let spans = addLaterClick([], at('2026-11-01T00:00:00.000Z'), now);
    spans = addLaterClick(spans, at('2026-11-08T00:00:00.000Z'), now);
    expect(spans).toEqual([{ code: 'AnaVid01', from: '2026-11-01T00:00:00.000Z', to: '2026-11-08T00:00:00.000Z' }]);
    spans = addLaterClick(spans, at('2026-11-15T00:00:00.001Z'), now);
    expect(spans).toHaveLength(2);
    spans = addLaterClick(spans, { code: 'BenVid01', clickedAt: '2026-11-02T00:00:00.000Z' }, now);
    expect(spans).toHaveLength(3);
    expect(spanCovers(spans.find((span) => span.from === '2026-11-01T00:00:00.000Z')!, '2026-11-15T00:00:00.000Z')).toBe(true);
    expect(spanCovers(spans.find((span) => span.from === '2026-11-01T00:00:00.000Z')!, '2026-11-15T00:00:00.001Z')).toBe(false);
    expect(spanCovers(spans[0], '2026-10-31T23:59:59.999Z')).toBe(false);
  });

  it('keeps at most 20 spans, the newest, none over 400 days old', () => {
    let spans = addLaterClick([], at('2025-10-01T00:00:00.000Z'), now);
    expect(addLaterClick(spans, at('2026-12-11T00:00:00.000Z'), now)).toEqual([{ code: 'AnaVid01', from: '2026-12-11T00:00:00.000Z', to: '2026-12-11T00:00:00.000Z' }]);
    spans = [];
    for (let i = 0; i < 30; i += 1) spans = addLaterClick(spans, { code: `Code${String(i).padStart(4, '0')}`, clickedAt: new Date(now.getTime() - i * 60_000).toISOString() }, now);
    expect(spans).toHaveLength(TRYBE_LATER_CLICKS_MAX);
    expect(spans[0].code).toBe('Code0000');
    expect(spans.some((span) => span.code === 'Code0025')).toBe(false);
  });
});

describe('payments kept for accounts with a code but no visitor ID (LP-341)', () => {
  const fact = { provider: 'paddle' as const, orderId: 'txn_1', amountCents: 1199, currency: 'USD', orderTime: '2026-10-01T10:00:00.000Z', sandbox: false, plus: true };

  it('keeps a real Plus payment without a visitor ID, inside 12 months of the first', () => {
    expect(codePaymentDecision(fact, undefined)).toEqual({ send: true });
    expect(orderDecision(fact, undefined, undefined)).toEqual({ send: false, why: 'no-vid' });
    expect(codePaymentDecision({ ...fact, sandbox: true }, undefined)).toEqual({ send: false, why: 'sandbox' });
    expect(codePaymentDecision({ ...fact, plus: false }, undefined)).toEqual({ send: false, why: 'not-plus' });
    expect(codePaymentDecision({ ...fact, amountCents: 0 }, undefined)).toEqual({ send: false, why: 'nothing-paid' });
    expect(codePaymentDecision({ ...fact, orderTime: '2027-10-01T10:00:00.000Z' }, '2026-10-01T10:00:00.000Z')).toEqual({ send: false, why: 'window-closed' });
  });

  it('names a payment by a stable id that is never a trybe_orders row id', () => {
    const id = codePaymentId('paddle', 'txn_1');
    expect(id).toBe(codePaymentId('paddle', 'txn_1'));
    expect(id).toMatch(/^nv_[a-f0-9]{32}$/);
    expect(id).not.toBe(codePaymentId('apple', 'txn_1'));
    expect(id).not.toBe(codePaymentId('paddle', 'txn_1', 'adj_1'));
    expect(id).not.toContain('txn_1');
    expect(BONUS_PAYMENT_ID_PATTERN.test(id)).toBe(true);
    expect(BONUS_PAYMENT_ID_PATTERN.test('65f0c0ffee0000000000abcd')).toBe(true);
    expect(BONUS_PAYMENT_ID_PATTERN.test('txn_1')).toBe(false);
  });
});
