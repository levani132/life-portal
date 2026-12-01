'use client';

import { useState } from 'react';
import type { BillingCheckout, BillingCurrency, BillingStatus } from '@life-portal/shared-types';
import { api } from './api';
import { useApi } from './hooks';
import { openPaddleCheckout } from './paddle';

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
export function usePlusCheckout(options?: { poll?: boolean }) {
  const read = useApi<BillingStatus>('/billing', { refreshInterval: options?.poll ? 3000 : 0 });
  const billing = read.data;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currency, setCurrency] = useState<BillingCurrency | undefined>(undefined);
  const chosen = billing ? (currency ?? likelyCurrency(billing.prices)) : undefined;
  const others = billing ? (Object.keys(billing.prices) as BillingCurrency[]).filter((each) => each !== chosen) : [];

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
          transactionId: answer.transactionId,
          ...(onCompleted ? {} : { successUrl: `${window.location.origin}/settings/ai-usage?checkout=done` }),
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
    start: (trial: boolean, onCompleted?: () => void) => chosen && go('/billing/checkout', { currency: chosen, ...(trial ? { trial: true } : {}) }, onCompleted),
    manage: () => go('/billing/portal'),
  };
}
