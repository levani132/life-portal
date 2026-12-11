import { bonusLines, commissionCents, crossCheckRange, sameLine, settled, settlesOn, trybeCredits, type BonusInput, type BonusPaymentRow, type SentBonusFacts } from './creator-bonus-rules';

const ANA = { id: 'creator_ana', name: 'Ana' };
const BEN = { id: 'creator_ben', name: 'Ben' };
const now = new Date('2026-12-11T12:00:00Z');
const click = '2026-10-01T10:00:00.000Z';

let seq = 0;
const order = (over: Partial<BonusPaymentRow> = {}): BonusPaymentRow => {
  seq += 1;
  return { id: `o${seq}`, userId: 'u1', kind: 'order', orderId: `txn_${seq}`, amountCents: 1000, currency: 'USD', orderTime: '2026-11-01T10:00:00.000Z', ...over };
};
const refund = (of: BonusPaymentRow, over: Partial<BonusPaymentRow> = {}): BonusPaymentRow => {
  seq += 1;
  return { id: `r${seq}`, userId: of.userId, kind: 'refund', orderId: of.orderId, amountCents: of.amountCents, currency: of.currency, orderTime: '2026-11-20T10:00:00.000Z', ...over };
};
const input = (payments: BonusPaymentRow[], over: Partial<BonusInput> = {}): BonusInput => ({
  payments,
  clicks: { u1: { code: 'AbCd1234', clickedAt: click }, u2: { code: 'BenVid01', clickedAt: click } },
  creators: { AbCd1234: ANA, BenVid01: BEN },
  sent: [],
  rateBp: 2000,
  now,
  ...over,
});
const sentFor = (paymentIds: string[], over: Partial<SentBonusFacts> = {}): SentBonusFacts => ({ creatorId: ANA.id, currency: 'USD', rateBp: 2000, paymentIds, deductions: [], ...over });

describe('Manual Bonus rules (LP-331)', () => {
  it('rounds the commission to whole minor units', () => {
    expect(commissionCents(1199, 2000)).toBe(240);
    expect(commissionCents(1000, 2000)).toBe(200);
    expect(commissionCents(-5, 2000)).toBe(0);
  });

  it('leaves to Trybe a payment within 7 × 24 h of the click, to the millisecond', () => {
    expect(trybeCredits(click, '2026-10-08T10:00:00.000Z')).toBe(true);
    expect(trybeCredits(click, '2026-10-08T10:00:00.001Z')).toBe(false);
    expect(trybeCredits(click, '2026-09-30T10:00:00.000Z')).toBe(false);
    const credited = order({ orderTime: '2026-10-08T10:00:00.000Z' });
    const owed = order({ orderTime: '2026-10-08T10:00:00.001Z' });
    const result = bonusLines(input([credited, owed]));
    expect(result.credited).toBe(1);
    expect(result.creators[0].lines[0].payments.map((payment) => payment.id)).toEqual([owed.id]);
  });

  it('owes the day-8 payment and renewals at the rate, per creator', () => {
    const first = order({ orderTime: '2026-10-09T10:00:00.000Z', amountCents: 1199 });
    const renewal = order({ orderTime: '2026-11-09T10:00:00.000Z', amountCents: 1199 });
    const ben = order({ userId: 'u2', orderTime: '2026-11-10T10:00:00.000Z', amountCents: 500 });
    const result = bonusLines(input([first, renewal, ben]));
    expect(result.creators.map((creator) => creator.name)).toEqual(['Ana', 'Ben']);
    expect(result.creators[0].lines[0]).toMatchObject({ currency: 'USD', grossCents: 480, deductedCents: 0, amountCents: 480, carryCents: 0 });
    expect(result.creators[1].lines[0].amountCents).toBe(100);
  });

  it('lists nothing for an account without a click', () => {
    expect(bonusLines(input([order({ userId: 'u9' })])).creators).toEqual([]);
  });

  it('stops at 12 months from the first payment', () => {
    const first = order({ orderTime: '2025-11-01T10:00:00.000Z' });
    const last = order({ orderTime: '2026-10-31T10:00:00.000Z' });
    const after = order({ orderTime: '2026-11-01T10:00:00.000Z' });
    const result = bonusLines(input([after, first, last], { clicks: { u1: { code: 'AbCd1234', clickedAt: '2025-10-01T10:00:00.000Z' } } }));
    expect(result.creators[0].lines[0].payments.map((payment) => payment.id)).toEqual([first.id, last.id]);
  });

  it('waits until a payment is 14 days old', () => {
    expect(settled('2026-11-27T12:00:00.000Z', now)).toBe(true);
    expect(settled('2026-11-27T12:00:00.001Z', now)).toBe(false);
    expect(settlesOn('2026-12-01T09:00:00.000Z')).toBe('2026-12-15');
    const old = order({ orderTime: '2026-11-20T10:00:00.000Z' });
    const fresh = order({ orderTime: '2026-12-01T09:00:00.000Z' });
    const fresher = order({ orderTime: '2026-12-05T09:00:00.000Z' });
    const line = bonusLines(input([old, fresh, fresher])).creators[0].lines[0];
    expect(line.payments.map((payment) => payment.id)).toEqual([old.id]);
    expect(line.waiting).toEqual({ count: 2, commissionCents: 400, settlesOn: '2026-12-15' });
  });

  it('owes only what was kept when a payment was refunded before its bonus was sent', () => {
    const paid = order();
    const part = refund(paid, { amountCents: 400 });
    const whole = order();
    const all = refund(whole);
    const line = bonusLines(input([paid, part, whole, all])).creators[0].lines[0];
    expect(line.payments).toEqual([{ id: paid.id, paidAt: paid.orderTime, amountCents: 1000, refundedCents: 400, commissionCents: 120 }]);
    expect(line.foldedRefundIds).toEqual([part.id]);
  });

  it('never lists a payment a sent bonus covered', () => {
    const paid = order();
    const next = order({ orderTime: '2026-11-15T10:00:00.000Z' });
    const result = bonusLines(input([paid, next], { sent: [sentFor([paid.id])] }));
    expect(result.creators[0].lines[0].payments.map((payment) => payment.id)).toEqual([next.id]);
    expect(bonusLines(input([paid], { sent: [sentFor([paid.id])] })).creators).toEqual([]);
  });

  it('takes a later refund off the next list, never below zero, and carries the rest', () => {
    const paid = order({ amountCents: 5000 });
    const back = refund(paid, { amountCents: 5000 });
    const small = order({ orderTime: '2026-11-15T10:00:00.000Z', amountCents: 1000 });
    const sent = [sentFor([paid.id])];
    // Owed 200 on the new payment, 1000 to take back: nothing to send, 800 waits.
    const first = bonusLines(input([paid, back, small], { sent })).creators[0].lines[0];
    expect(first).toMatchObject({ grossCents: 200, deductedCents: 200, amountCents: 0, carryCents: 800 });
    expect(first.deductions).toEqual([{ id: back.id, refundedAt: back.orderTime, cents: 200 }]);
    // Once that line is sent, 800 is still to take back; the next payment absorbs it.
    const sent2 = [...sent, sentFor([small.id], { deductions: [{ id: back.id, cents: 200 }] })];
    const onlyCarry = bonusLines(input([paid, back, small], { sent: sent2 })).creators[0].lines[0];
    expect(onlyCarry).toMatchObject({ payments: [], grossCents: 0, amountCents: 0, carryCents: 800 });
    const big = order({ orderTime: '2026-11-20T10:00:00.000Z', amountCents: 10_000 });
    const later = bonusLines(input([paid, back, small, big], { sent: sent2 })).creators[0].lines[0];
    expect(later).toMatchObject({ grossCents: 2000, deductedCents: 800, amountCents: 1200, carryCents: 0 });
  });

  it('never takes back more than the bonus paid on a payment, at its own rate', () => {
    const paid = order({ amountCents: 1000 });
    const before = refund(paid, { amountCents: 500 });
    const after = refund(paid, { amountCents: 500 });
    const again = refund(paid, { amountCents: 500 });
    const fresh = order({ orderTime: '2026-11-15T10:00:00.000Z', amountCents: 10_000 });
    const sent = [sentFor([paid.id, before.id], { rateBp: 1000 })];
    const line = bonusLines(input([paid, before, after, again, fresh], { sent })).creators[0].lines[0];
    // 10% of the 500 kept was paid: only 50 comes back, whatever is refunded afterwards.
    expect(line.deductions).toEqual([{ id: after.id, refundedAt: after.orderTime, cents: 50 }]);
    expect(line.amountCents).toBe(2000 - 50);
  });

  it('keeps currencies apart', () => {
    const usd = order({ amountCents: 1000 });
    const eur = order({ currency: 'EUR', amountCents: 999 });
    const lines = bonusLines(input([usd, eur])).creators[0].lines;
    expect(lines.map((line) => [line.currency, line.amountCents])).toEqual([
      ['EUR', 200],
      ['USD', 200],
    ]);
  });

  it('counts codes Trybe does not name, and lists nothing for them', () => {
    const result = bonusLines(input([order(), order()], { creators: {} }));
    expect(result.creators).toEqual([]);
    expect(result.unknownCodes).toEqual([{ code: 'AbCd1234', payments: 2 }]);
  });

  it('compares with Trybe from the first payment to yesterday, at most 365 days', () => {
    expect(crossCheckRange('2026-12-11', [])).toBeUndefined();
    expect(crossCheckRange('2026-12-11', ['2026-11-20T10:00:00Z', '2026-11-01T10:00:00Z'])).toEqual({ start: '2026-11-01', end: '2026-12-10' });
    expect(crossCheckRange('2026-12-11', ['2024-01-01T00:00:00Z'])).toEqual({ start: '2025-12-11', end: '2026-12-10' });
    expect(crossCheckRange('2026-12-11', ['2026-12-11T00:00:00Z'])).toBeUndefined();
  });

  it('marks only the line the developer saw', () => {
    const a = order();
    const b = order({ orderTime: '2026-11-02T10:00:00.000Z' });
    const line = bonusLines(input([a, b])).creators[0].lines[0];
    expect(sameLine(line, [b.id, a.id], 400)).toBe(true);
    expect(sameLine(line, [a.id], 200)).toBe(false);
    expect(sameLine(line, [a.id, b.id], 399)).toBe(false);
    expect(sameLine(undefined, [], 0)).toBe(false);
  });
});
