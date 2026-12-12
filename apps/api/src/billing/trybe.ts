import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { InjectModel, Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Cron } from '@nestjs/schedule';
import { isValidObjectId, type Model } from 'mongoose';
import { User } from '../auth/schemas/user.schema';
import { CONFIG, type AppConfig } from '../config/configuration';
import { addLaterClick, cleanLaterClick, codePaymentDecision, codePaymentId, fromMinor, orderDecision, sendOutcome, type PaymentFact, type RefundFact, type TrybeClickSpan } from './trybe-rules';

/**
 * LP-287 (spec 062): payments reported to Trybe so the creator who sent a person is paid.
 *
 * A payment handler only queues a row here (`queueOrder`, `queueRefund`); that never throws and is
 * never what makes a payment fail. A schedule sends the queue with retries. The API key lives in
 * the environment only (`TRYBE_ORDERS_API_KEY`): it is added when sending and never stored.
 * Without it, rows wait and nothing is sent.
 */
@Schema({ collection: 'trybe_orders', timestamps: true, versionKey: false })
export class TrybeOrderRow {
  @Prop({ required: true, index: true }) userId!: string;
  @Prop({ required: true, type: String }) kind!: 'order' | 'refund';
  @Prop({ required: true, type: String }) provider!: string;
  /** The provider's id for the charge: Trybe's `orderId`. */
  @Prop({ required: true }) orderId!: string;
  /** A refund's own id at the provider (empty for an order, so the unique index holds). */
  @Prop({ required: true, default: '' }) refundId!: string;
  /** Gross, in minor units of `currency`. */
  @Prop({ required: true }) amountCents!: number;
  @Prop({ required: true }) currency!: string;
  /** The visitor ID the account came with. */
  @Prop({ required: true }) vid!: string;
  /** When it was paid or refunded (ISO 8601). */
  @Prop({ required: true }) orderTime!: string;
  @Prop({ required: true, type: String, default: 'pending' }) status!: 'pending' | 'sent' | 'rejected' | 'failed';
  @Prop({ required: true, default: 0 }) attempts!: number;
  /** Not before this (ISO 8601). */
  @Prop({ required: true }) nextAt!: string;
  /** Trybe's last HTTP status, for the logs; absent when it did not answer. */
  @Prop() lastStatus?: number;
}
export const TrybeOrderSchema = SchemaFactory.createForClass(TrybeOrderRow);
TrybeOrderSchema.index({ kind: 1, orderId: 1, refundId: 1 }, { unique: true });
TrybeOrderSchema.index({ status: 1, nextAt: 1 });

/**
 * LP-341: the Plus payments and refunds of an account that came through a creator link (it has a
 * `trybeCode`) but has no visitor ID, because marketing cookies were declined. Trybe never hears of
 * them (an order needs the visitor ID), so it credits none, and the creator is paid for all of them
 * by Manual Bonus. Never sent anywhere; read only for the developer's bonus list and the creators'
 * performance counts, by `TrybeService`. `paymentId` is the id a bonus records (`codePaymentId()`).
 * Deleted with the account, like `trybe_orders`.
 */
@Schema({ collection: 'code_payments', timestamps: true, versionKey: false })
export class CodePaymentRow {
  @Prop({ required: true, index: true }) userId!: string;
  @Prop({ required: true, type: String }) kind!: 'order' | 'refund';
  @Prop({ required: true, type: String }) provider!: string;
  /** The provider's id for the charge. */
  @Prop({ required: true }) orderId!: string;
  /** A refund's own id at the provider (empty for an order, so the unique index holds). */
  @Prop({ required: true, default: '' }) refundId!: string;
  /** `codePaymentId(provider, orderId, refundId)`: what a Manual Bonus names it by. */
  @Prop({ required: true, unique: true }) paymentId!: string;
  /** Gross, in minor units of `currency`. */
  @Prop({ required: true }) amountCents!: number;
  @Prop({ required: true }) currency!: string;
  /** When it was paid or refunded (ISO 8601). */
  @Prop({ required: true }) orderTime!: string;
}
export const CodePaymentSchema = SchemaFactory.createForClass(CodePaymentRow);
CodePaymentSchema.index({ kind: 1, orderId: 1, refundId: 1 }, { unique: true });

const TRYBE_API = 'https://jointrybe.com/attribution/v1';

/** One POST to Trybe: its status (undefined when it never answered) and any `Retry-After`. */
@Injectable()
export class TrybeGateway {
  async post(path: '/orders' | '/orders/refunds', body: Record<string, unknown>): Promise<{ status?: number; retryAfter?: number }> {
    try {
      const response = await fetch(`${TRYBE_API}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
      const retryAfter = Number(response.headers.get('retry-after'));
      return { status: response.status, ...(Number.isFinite(retryAfter) && retryAfter > 0 ? { retryAfter } : {}) };
    } catch {
      return {};
    }
  }
}

@Injectable()
export class TrybeService implements OnModuleInit {
  private readonly logger = new Logger('Trybe');
  /** Trybe refused the key: nothing more is sent until the process restarts with a new one. */
  private badKey = false;
  private draining = false;

  constructor(
    @InjectModel(TrybeOrderRow.name) private readonly rows: Model<TrybeOrderRow>,
    @InjectModel(CodePaymentRow.name) private readonly codePayments: Model<CodePaymentRow>,
    @InjectModel(User.name) private readonly users: Model<User>,
    @Inject(CONFIG) private readonly config: AppConfig,
    private readonly gateway: TrybeGateway,
  ) {}

  onModuleInit(): void {
    if (!this.config.trybeOrdersApiKey) this.logger.log('Trybe orders are off (TRYBE_ORDERS_API_KEY is not set): payments are queued, nothing is sent.');
  }

  /** The visitor ID and link code an account came with, if any. Read here only; never returned anywhere. */
  private async attributionOf(userId: string): Promise<{ vid?: string; code?: string }> {
    if (!isValidObjectId(userId)) return {};
    const user = await this.users.findById(userId).select('attribution kind').lean<{ attribution?: { trybeVid?: string; trybeCode?: string }; kind?: string }>();
    return user && user.kind !== 'page' ? { vid: user.attribution?.trybeVid, code: user.attribution?.trybeCode } : {};
  }

  /**
   * A payment the server heard about from a provider. Queued as an order when the rules say so
   * (`orderDecision`); a repeat of the same charge is the same row. LP-341: an account with a link
   * code but no visitor ID keeps it in `code_payments` instead (`codePaymentDecision`), for the
   * creator's Manual Bonus; nothing goes to Trybe. Never throws.
   */
  async queueOrder(userId: string, fact: PaymentFact): Promise<void> {
    try {
      const { vid, code } = await this.attributionOf(userId);
      if (!vid) {
        if (code) await this.keepCodePayment(userId, fact);
        return;
      }
      const first = await this.rows.findOne({ userId, kind: 'order' }).sort({ orderTime: 1 }).select('orderTime').lean();
      const decision = orderDecision(fact, vid, first?.orderTime);
      if (decision.send === false) {
        if (decision.why === 'window-closed') this.logger.log('A payment after the 12 months of attribution; not reported.');
        return;
      }
      await this.rows.updateOne(
        { kind: 'order', orderId: fact.orderId, refundId: '' },
        { $setOnInsert: { userId, provider: fact.provider, amountCents: fact.amountCents, currency: fact.currency, vid, orderTime: fact.orderTime, status: 'pending', attempts: 0, nextAt: new Date().toISOString() } },
        { upsert: true },
      );
    } catch (error) {
      this.logger.warn(`could not queue an order: ${(error as Error).message}`);
    }
  }

  /**
   * LP-331: what the creators' Manual Bonuses are worked out from (`creator-bonus-rules.ts`): every
   * reported (or, LP-341, kept in `code_payments`) payment and refund of the accounts that came through a creator link or opened one
   * later (LP-333), each such account's sign-up click, and its later clicks. Read only for the
   * developer's bonus list; account ids never leave the API.
   */
  async bonusFacts(): Promise<{
    payments: BonusFactsPayment[];
    clicks: Record<string, { code: string; clickedAt: string }>;
    later: Record<string, TrybeClickSpan[]>;
  }> {
    const users = await this.users
      .find({ $or: [{ 'attribution.trybeCode': { $exists: true } }, { 'attribution.clicks.0': { $exists: true } }], kind: { $ne: 'page' } })
      .select('attribution')
      .lean<{ _id: unknown; attribution?: { trybeCode?: string; clickedAt?: Date; clicks?: { code: string; from: Date; to: Date }[] } }[]>();
    const clicks: Record<string, { code: string; clickedAt: string }> = {};
    const later: Record<string, TrybeClickSpan[]> = {};
    for (const user of users) {
      const { trybeCode, clickedAt, clicks: spans } = user.attribution ?? {};
      if (trybeCode && clickedAt) clicks[String(user._id)] = { code: trybeCode, clickedAt: new Date(clickedAt).toISOString() };
      if (spans?.length) later[String(user._id)] = spans.map(spanOut);
    }
    const ids = [...new Set([...Object.keys(clicks), ...Object.keys(later)])];
    if (!ids.length) return { payments: [], clicks, later };
    return { payments: await this.paymentsOf(ids), clicks, later };
  }

  /**
   * LP-333: a creator link (`?trybe=<code>`) the signed-in person opened, with marketing consent.
   * Kept on the account's attribution (`select: false`, never in a response) as spans of clicks
   * (`addLaterClick()`), so a payment Trybe credits after this click is never a bonus too. A code
   * that does not look like one, or a page, records nothing. Answers nothing either way.
   */
  async recordClick(userId: string, code: unknown, clickedAt: unknown, now = new Date()): Promise<void> {
    const click = cleanLaterClick(code, clickedAt, now);
    if (!click || !isValidObjectId(userId)) return;
    const user = await this.users.findById(userId).select('attribution kind').lean<{ attribution?: { clicks?: { code: string; from: Date; to: Date }[] }; kind?: string }>();
    if (!user || user.kind === 'page') return;
    const spans = addLaterClick((user.attribution?.clicks ?? []).map(spanOut), click, now);
    await this.users.updateOne({ _id: userId }, { $set: { 'attribution.clicks': spans.map((span) => ({ code: span.code, from: new Date(span.from), to: new Date(span.to) })) } });
  }

  /**
   * LP-332: the accounts that came through a creator link, each with its code and its reported
   * (or, LP-341, kept) Plus payments (gross, and what was refunded of each), for the creators' performance counts.
   * Pages are left out. Account ids never leave the API: the caller turns these into counts.
   */
  async codeAccounts(): Promise<{ userId: string; code: string; bio?: boolean; payments: { paidAt: string; amountCents: number; refundedCents: number; currency: string }[] }[]> {
    const users = await this.users
      .find({ 'attribution.trybeCode': { $exists: true }, kind: { $ne: 'page' } })
      .select('attribution')
      .lean<{ _id: unknown; attribution?: { trybeCode?: string; via?: string } }[]>();
    // LP-355: `bio` when the sign-up's click came through the creator's bio link.
    const accounts = users.flatMap((user) =>
      user.attribution?.trybeCode ? [{ userId: String(user._id), code: user.attribution.trybeCode, ...(user.attribution.via === 'bio' ? { bio: true } : {}) }] : [],
    );
    if (!accounts.length) return [];
    // LP-341: with the payments kept for accounts with no visitor ID, which Trybe never heard of.
    const rows = await this.paymentsOf(accounts.map((account) => account.userId));
    const refunded = new Map<string, number>();
    for (const row of rows) if (row.kind === 'refund') refunded.set(row.orderId, (refunded.get(row.orderId) ?? 0) + row.amountCents);
    const paymentsOf = new Map<string, { paidAt: string; amountCents: number; refundedCents: number; currency: string }[]>();
    for (const row of rows) {
      if (row.kind !== 'order') continue;
      const list = paymentsOf.get(row.userId) ?? [];
      list.push({ paidAt: row.orderTime, amountCents: row.amountCents, refundedCents: Math.min(row.amountCents, refunded.get(row.orderId) ?? 0), currency: row.currency });
      paymentsOf.set(row.userId, list);
    }
    return accounts.map((account) => ({ ...account, payments: paymentsOf.get(account.userId) ?? [] }));
  }

  /** LP-341: a payment of an account with a link code and no visitor ID, kept for its creator's bonus. */
  private async keepCodePayment(userId: string, fact: PaymentFact): Promise<void> {
    const first = await this.codePayments.findOne({ userId, kind: 'order' }).sort({ orderTime: 1 }).select('orderTime').lean();
    const decision = codePaymentDecision(fact, first?.orderTime);
    if (decision.send === false) return;
    await this.codePayments.updateOne(
      { kind: 'order', orderId: fact.orderId, refundId: '' },
      { $setOnInsert: { userId, provider: fact.provider, paymentId: codePaymentId(fact.provider, fact.orderId), amountCents: fact.amountCents, currency: fact.currency, orderTime: fact.orderTime } },
      { upsert: true },
    );
  }

  /**
   * The order already kept for a charge, if any (a refund is kept only for one of ours): one queued
   * for Trybe, or (LP-341) one in `code_payments`.
   */
  async order(orderId: string): Promise<{ userId: string; provider: string; amountCents: number; currency: string; vid?: string } | null> {
    const queued = await this.rows.findOne({ kind: 'order', orderId, refundId: '' }).select('userId provider amountCents currency vid').lean();
    if (queued) return queued;
    return this.codePayments.findOne({ kind: 'order', orderId, refundId: '' }).select('userId provider amountCents currency').lean();
  }

  /** Money back on a charge we reported (or kept, LP-341). Nothing for one we did not. Never throws. */
  async queueRefund(refund: RefundFact): Promise<void> {
    try {
      const order = await this.order(refund.orderId);
      if (!order) return;
      if (!order.vid) {
        await this.keepCodeRefund(refund, order);
        return;
      }
      if (refund.currency !== order.currency) {
        this.logger.warn('A refund in another currency than its order; not reported.');
        return;
      }
      await this.rows.updateOne(
        { kind: 'refund', orderId: refund.orderId, refundId: refund.refundId },
        {
          $setOnInsert: {
            userId: order.userId,
            provider: order.provider,
            amountCents: Math.min(refund.amountCents, order.amountCents),
            currency: order.currency,
            vid: order.vid,
            orderTime: new Date().toISOString(),
            status: 'pending',
            attempts: 0,
            nextAt: new Date().toISOString(),
          },
        },
        { upsert: true },
      );
    } catch (error) {
      this.logger.warn(`could not queue a refund: ${(error as Error).message}`);
    }
  }

  /** LP-341: money back on a kept `code_payments` charge, in its currency, at most what was paid. */
  private async keepCodeRefund(refund: RefundFact, order: { userId: string; provider: string; amountCents: number; currency: string }): Promise<void> {
    if (refund.currency !== order.currency) {
      this.logger.warn('A refund in another currency than its payment; not kept.');
      return;
    }
    await this.codePayments.updateOne(
      { kind: 'refund', orderId: refund.orderId, refundId: refund.refundId },
      {
        $setOnInsert: {
          userId: order.userId,
          provider: order.provider,
          paymentId: codePaymentId(order.provider, refund.orderId, refund.refundId),
          amountCents: Math.min(refund.amountCents, order.amountCents),
          currency: order.currency,
          orderTime: new Date().toISOString(),
        },
      },
      { upsert: true },
    );
  }

  /**
   * The reported payments and refunds of these accounts, as the bonus and performance rules read
   * them; LP-341: with the kept `code_payments` ones, marked `notReported` (Trybe never heard of them).
   */
  private async paymentsOf(ids: string[]): Promise<BonusFactsPayment[]> {
    const [rows, kept] = await Promise.all([
      this.rows.find({ userId: { $in: ids } }).select('userId kind orderId amountCents currency orderTime').lean(),
      this.codePayments.find({ userId: { $in: ids } }).select('userId kind orderId paymentId amountCents currency orderTime').lean(),
    ]);
    return [
      ...rows.map((row) => ({ id: String(row._id), userId: row.userId, kind: row.kind, orderId: row.orderId, amountCents: row.amountCents, currency: row.currency, orderTime: row.orderTime })),
      ...kept.map((row) => ({ id: row.paymentId, userId: row.userId, kind: row.kind, orderId: row.orderId, amountCents: row.amountCents, currency: row.currency, orderTime: row.orderTime, notReported: true as const })),
    ];
  }

  @Cron('30 */2 * * * *', { name: 'trybe-orders' })
  async scheduled(): Promise<void> {
    if (this.config.disableSchedules) return;
    await this.drain();
  }

  /** Sends what is due, oldest first, orders before their refunds. */
  async drain(now = new Date(), limit = 50): Promise<number> {
    const apiKey = this.config.trybeOrdersApiKey;
    if (!apiKey || this.badKey || this.draining) return 0;
    this.draining = true;
    let sent = 0;
    try {
      const due = await this.rows.find({ status: 'pending', nextAt: { $lte: now.toISOString() } }).sort({ kind: 1, orderTime: 1 }).limit(limit).lean();
      for (const row of due) {
        if (this.badKey) break;
        const body =
          row.kind === 'order'
            ? { apiKey, orderId: row.orderId, value: fromMinor(row.amountCents, row.currency), currency: row.currency, vid: row.vid, orderTime: row.orderTime }
            : { apiKey, orderId: row.orderId, refundId: row.refundId, amount: fromMinor(row.amountCents, row.currency), currency: row.currency };
        const answer = await this.gateway.post(row.kind === 'order' ? '/orders' : '/orders/refunds', body);
        const attempts = row.attempts + 1;
        const outcome = sendOutcome(row.kind, answer.status, attempts, now, answer.retryAfter);
        if (outcome.status === 'bad-key') {
          this.badKey = true;
          this.logger.error('Trybe refused the API key (403): nothing more is sent until TRYBE_ORDERS_API_KEY is fixed and the API restarts.');
          await this.rows.updateOne({ _id: row._id }, { $set: { attempts, lastStatus: 403 } });
          break;
        }
        const status = outcome.status === 'pending' ? 'pending' : outcome.status;
        await this.rows.updateOne(
          { _id: row._id },
          { $set: { status, attempts, ...(outcome.status === 'pending' ? { nextAt: outcome.nextAt } : {}), ...(answer.status ? { lastStatus: answer.status } : {}) } },
        );
        if (status === 'sent') sent += 1;
        if (status === 'rejected' || status === 'failed') this.logger.warn(`Trybe ${row.kind} ${status} (HTTP ${answer.status ?? 'none'}).`);
      }
    } finally {
      this.draining = false;
    }
    return sent;
  }
}

function spanOut(span: { code: string; from: Date | string; to: Date | string }): TrybeClickSpan {
  return { code: span.code, from: new Date(span.from).toISOString(), to: new Date(span.to).toISOString() };
}

/** A payment or refund as the bonus rules read it (`BonusPaymentRow` in `creator-bonus-rules.ts`). */
export interface BonusFactsPayment {
  id: string;
  userId: string;
  kind: 'order' | 'refund';
  orderId: string;
  amountCents: number;
  currency: string;
  orderTime: string;
  /** LP-341: kept in `code_payments`, never reported to Trybe, so Trybe credits none of it. */
  notReported?: true;
}
