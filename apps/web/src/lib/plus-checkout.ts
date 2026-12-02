'use client';

import { useState } from 'react';
import type { BillingCheckout, BillingCurrency, BillingInterval, BillingStatus } from '@life-portal/shared-types';
import { api } from './api';
import { revalidate, useApi } from './hooks';
import { openPaddleCheckout } from './paddle';
import { isNativeApp } from './native';
import { publicOrigin } from './native-build';

export const money = (cents: number, currency: BillingCurrency) =>
  new Intl.NumberFormat(undefined, { style: 'currency', currency: currency.toUpperCase(), minimumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);

/** A guess at the person's currency from their time zone: euro in Europe, dollars elsewhere. */
function likelyCurrency(prices: BillingStatus['prices']): BillingCurrency | undefined {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
  const preferred: BillingCurrency = zone.startsWith('Europe/') ? 'eur' : 'usd';
  return prices[preferred] != null ? preferred : (Object.keys(prices)[0] as BillingCurrency | undefined);
}

/**
 * Buying Plus, starting its free week, or opening the provider's page to manage it (LP-69). The
 * server makes the checkout; Plus turns on when the provider tells the server, never from here.
 * `billing` is undefined while loading; `billing.available` is false until payments are set up.
 */
/** A subscription's price as words, from the status the server gave: "$11.99 a month". */
export function subscriptionPrice(billing: BillingStatus): string | undefined {
  const subscription = billing.subscription;
  if (!subscription?.currency) return undefined;
  const yearly = subscription.interval === 'year';
  const cents = yearly ? billing.yearPrices?.[subscription.currency] : billing.prices[subscription.currency];
  return cents == null ? undefined : `${money(cents, subscription.currency)} a ${yearly ? 'year' : 'month'}`;
}

export type PlusCheckout = ReturnType<typeof usePlusCheckout>;

export function usePlusCheckout(options?: { poll?: boolean }) {
  const read = useApi<BillingStatus>('/billing', { refreshInterval: options?.poll ? 3000 : 0 });
  // LP-70: the stores allow only their own payments inside an app; Plus is sold there by LP-71.
  const billing = read.data && isNativeApp() ? { ...read.data, available: false } : read.data;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currency, setCurrency] = useState<BillingCurrency | undefined>(undefined);
  const chosen = billing ? (currency ?? likelyCurrency(billing.prices)) : undefined;
  const others = billing ? (Object.keys(billing.prices) as BillingCurrency[]).filter((each) => each !== chosen) : [];
  // Monthly or yearly (LP-91). Yearly is offered first where the currency has it.
  const [picked, setInterval] = useState<BillingInterval | undefined>(undefined);
  const yearCents = billing && chosen ? billing.yearPrices?.[chosen] : undefined;
  const monthCents = billing && chosen ? billing.prices[chosen] : undefined;
  const interval: BillingInterval = yearCents == null ? 'month' : (picked ?? 'year');
  const plans = [
    ...(yearCents != null && chosen ? [{ interval: 'year' as const, cents: yearCents, label: `${money(yearCents, chosen)} a year` }] : []),
    ...(monthCents != null && chosen ? [{ interval: 'month' as const, cents: monthCents, label: `${money(monthCents, chosen)} a month` }] : []),
  ];
  /** How much less a year costs than twelve months, in whole percent; undefined when it is not less. */
  const yearSaving = yearCents != null && monthCents ? Math.round((1 - yearCents / (monthCents * 12)) * 100) : undefined;

  const go = (path: string, body?: unknown, onCompleted?: () => void) => {
    setPending(true);
    setError(null);
    api
      .post<BillingCheckout>(path, body)
      .then(async (answer) => {
        if ('url' in answer) return window.location.assign(answer.url);
        // Paddle: its checkout opens over this page. With `onCompleted` the page stays and is told
        // when the checkout is closed after paying; otherwise Paddle returns to AI this month.
        if (!billing?.paddle) throw new Error('Payments are not set up.');
        let completed = false;
        await openPaddleCheckout({
          clientToken: billing.paddle.clientToken,
          sandbox: billing.paddle.sandbox,
          ...(billing.paddle.customerId ? { customerId: billing.paddle.customerId } : {}),
          transactionId: answer.transactionId,
          ...(onCompleted ? {} : { successUrl: `${publicOrigin()}/settings/ai-usage?checkout=done` }),
          onEvent: (name) => {
            if (name === 'checkout.completed') completed = true;
            if (name !== 'checkout.closed') return;
            setPending(false);
            if (completed) onCompleted?.();
          },
        });
        setPending(false);
      })
      .catch((caught: unknown) => {
        setError(caught instanceof Error ? caught.message : 'That did not work. Try again.');
        setPending(false);
      });
  };

  return {
    billing,
    /** The read has answered or failed: safe to decide between the card trial and the plain one. */
    settled: !!billing || !!read.error,
    chosen,
    others,
    setCurrency,
    pending,
    error,
    /** `trial`: the free week first (card now, charged when it ends); otherwise the first month now. */
    interval,
    setInterval,
    plans,
    yearSaving: yearSaving && yearSaving > 0 ? yearSaving : undefined,
    /** The chosen plan's price as words: "$79.99 a year". Undefined until prices are known. */
    price: plans.find((plan) => plan.interval === interval)?.label,
    start: (trial: boolean, onCompleted?: () => void) => chosen && go('/billing/checkout', { currency: chosen, interval, ...(trial ? { trial: true } : {}) }, onCompleted),
    manage: () => go('/billing/portal'),
    /**
     * The developer or a team member switches between test and real payments (LP-94). The page is
     * loaded again, because Paddle.js is set up once per page for one of the two.
     */
    useRealPayments: (live: boolean) => {
      setPending(true);
      setError(null);
      api
        .post('/billing/environment', { live })
        .then(() => window.location.reload())
        .catch((caught: unknown) => {
          setError(caught instanceof Error ? caught.message : 'That did not work. Try again.');
          setPending(false);
        });
    },
    /** Take back a cancellation before the period ends: Plus renews as before, nothing is charged now. */
    keep: () => {
      setPending(true);
      setError(null);
      api
        .post('/billing/keep')
        .then(() => Promise.all([revalidate('/billing'), revalidate('/ai/')]))
        .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'That did not work. Try again.'))
        .finally(() => setPending(false));
    },
  };
}
