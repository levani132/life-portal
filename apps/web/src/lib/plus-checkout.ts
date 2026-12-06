'use client';

import { useEffect, useState } from 'react';
import type {
  BillingCheckout,
  BillingCurrency,
  BillingInterval,
  BillingStatus,
  StoreSubscription,
} from '@life-portal/shared-types';
import { api } from './api';
import { useSignedInUser } from './auth-context';
import { revalidate, useApi } from './hooks';
import { openPaddleCheckout } from './paddle';
import { isNativeApp, nativePlatform } from './native';
import { publicOrigin } from './native-build';
import {
  storeBuy,
  storeKey,
  storeManageUrl,
  storePlans,
  storeRestore,
  type StorePlan,
} from './store-purchases';

/** The store an app sells through, by the name people know it by. */
export function storeName(store?: 'apple' | 'google'): string {
  return (store ?? (nativePlatform() === 'android' ? 'google' : 'apple')) ===
    'google'
    ? 'Google Play'
    : 'the App Store';
}

/** The store's own name for "your … subscriptions": "App Store" or "Google Play". */
export function storeShortName(store?: 'apple' | 'google'): string {
  return storeName(store).replace(/^the /, '');
}

/** A subscription that gives Plus now: paying, in its free week, or retrying a failed payment. */
export const paying = (subscription: { status: string } | undefined): boolean =>
  !!subscription &&
  ['active', 'trialing', 'past_due'].includes(subscription.status);

/** The store subscription when it gives Plus now (LP-71). */
export const payingInStore = (
  billing: BillingStatus | undefined,
): StoreSubscription | undefined =>
  paying(billing?.storeSubscription) ? billing?.storeSubscription : undefined;

export const money = (cents: number, currency: BillingCurrency) =>
  new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency: currency.toUpperCase(),
    minimumFractionDigits: cents % 100 ? 2 : 0,
  }).format(cents / 100);

/** A guess at the person's currency from their time zone: euro in Europe, dollars elsewhere. */
function likelyCurrency(
  prices: BillingStatus['prices'],
): BillingCurrency | undefined {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
  const preferred: BillingCurrency = zone.startsWith('Europe/') ? 'eur' : 'usd';
  return prices[preferred] != null
    ? preferred
    : (Object.keys(prices)[0] as BillingCurrency | undefined);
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
  const cents = yearly
    ? billing.yearPrices?.[subscription.currency]
    : billing.prices[subscription.currency];
  return cents == null
    ? undefined
    : `${money(cents, subscription.currency)} a ${yearly ? 'year' : 'month'}`;
}

export type PlusCheckout = ReturnType<typeof usePlusCheckout>;

export function usePlusCheckout(options?: { poll?: boolean }) {
  const read = useApi<BillingStatus>('/billing', {
    refreshInterval: options?.poll ? 3000 : 0,
  });
  const userId = useSignedInUser()?.id;
  // LP-70/LP-71: inside an app the stores allow only their own payments: Plus is sold there
  // through RevenueCat where its key is set, and never through Paddle or a link to the web.
  const key = storeKey(read.data);
  const store = !!key;
  const [storePlanList, setStorePlans] = useState<StorePlan[] | undefined>(
    undefined,
  );
  const [storeFailed, setStoreFailed] = useState(false);
  useEffect(() => {
    if (!key || !userId) return undefined;
    let live = true;
    storePlans(key, userId)
      .then((list) => live && setStorePlans(list))
      .catch(() => live && setStoreFailed(true));
    return () => {
      live = false;
    };
  }, [key, userId]);
  const billing =
    read.data && isNativeApp()
      ? { ...read.data, available: store && !!storePlanList?.length }
      : read.data;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currency, setCurrency] = useState<BillingCurrency | undefined>(
    undefined,
  );
  const chosen =
    billing && !store
      ? (currency ?? likelyCurrency(billing.prices ?? {}))
      : undefined;
  const others =
    billing && !store
      ? (Object.keys(billing.prices ?? {}) as BillingCurrency[]).filter(
          (each) => each !== chosen,
        )
      : [];
  // Monthly or yearly (LP-91). Yearly is offered first where the currency has it.
  const [picked, setInterval] = useState<BillingInterval | undefined>(
    undefined,
  );
  const storeYear = storePlanList?.find((plan) => plan.interval === 'year');
  const storeMonth = storePlanList?.find((plan) => plan.interval === 'month');
  const yearCents = store
    ? storeYear
      ? Math.round(storeYear.package.product.price * 100)
      : undefined
    : billing && chosen
      ? billing.yearPrices?.[chosen]
      : undefined;
  const monthCents = store
    ? storeMonth
      ? Math.round(storeMonth.package.product.price * 100)
      : undefined
    : billing && chosen
      ? billing.prices?.[chosen]
      : undefined;
  const interval: BillingInterval =
    yearCents == null ? 'month' : (picked ?? 'year');
  const plans = store
    ? (storePlanList ?? []).map((plan) => ({
        interval: plan.interval,
        cents: Math.round(plan.package.product.price * 100),
        label: plan.label,
      }))
    : [
        ...(yearCents != null && chosen
          ? [
              {
                interval: 'year' as const,
                cents: yearCents,
                label: `${money(yearCents, chosen)} a year`,
              },
            ]
          : []),
        ...(monthCents != null && chosen
          ? [
              {
                interval: 'month' as const,
                cents: monthCents,
                label: `${money(monthCents, chosen)} a month`,
              },
            ]
          : []),
      ];
  const storePlan = storePlanList?.find((plan) => plan.interval === interval);

  /** In the app: the store's own sheet, then the server reads RevenueCat (never this page). */
  const buyInStore = (onCompleted?: () => void) => {
    if (!key || !userId || !storePlan) return;
    setPending(true);
    setError(null);
    storeBuy(key, userId, storePlan)
      .then(async (bought) => {
        if (!bought) return;
        await Promise.all([revalidate('/billing'), revalidate('/ai/')]);
        if (onCompleted) onCompleted();
        else window.location.assign('/settings/ai-usage?checkout=done');
      })
      .catch((caught: unknown) =>
        setError(
          caught instanceof Error && caught.message
            ? caught.message
            : 'The purchase did not go through. Try again.',
        ),
      )
      .finally(() => setPending(false));
  };
  /** How much less a year costs than twelve months, in whole percent; undefined when it is not less. */
  const yearSaving =
    yearCents != null && monthCents
      ? Math.round((1 - yearCents / (monthCents * 12)) * 100)
      : undefined;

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
          ...(billing.paddle.customerId
            ? { customerId: billing.paddle.customerId }
            : {}),
          transactionId: answer.transactionId,
          ...(onCompleted
            ? {}
            : {
                successUrl: `${publicOrigin()}/settings/ai-usage?checkout=done`,
              }),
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
        setError(
          caught instanceof Error
            ? caught.message
            : 'That did not work. Try again.',
        );
        setPending(false);
      });
  };

  return {
    billing,
    /** The read has answered or failed: safe to decide between the card trial and the plain one. */
    settled:
      (!!billing && (!store || !!storePlanList || storeFailed)) || !!read.error,
    /** Sold through the App Store or Google Play (in the app), not on the web. */
    store,
    /**
     * Whether "Start my free week" can mean what it says: on the web always; in the app only when
     * the store will give this person its free trial on the chosen plan (one per Apple ID). An app
     * that cannot sell (Android: Google Play has no merchants in Georgia; LP-71) offers none, since
     * the server refuses the week without a card while payments are set up.
     */
    trialOffered: store ? !!storePlan?.trialDays : !isNativeApp(),
    /** The store's free trial in days, on the chosen plan. */
    storeTrialDays: storePlan?.trialDays,
    /** "Restore purchases", required by Apple: a subscription bought on this Apple ID or Google account. */
    restore: () => {
      if (!key || !userId) return;
      setPending(true);
      setError(null);
      storeRestore(key, userId)
        .then(() => Promise.all([revalidate('/billing'), revalidate('/ai/')]))
        .catch((caught: unknown) =>
          setError(
            caught instanceof Error && caught.message
              ? caught.message
              : 'Nothing could be restored. Try again.',
          ),
        )
        .finally(() => setPending(false));
    },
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
    /** In the app the store decides the free trial itself: `trial` only matters on the web. */
    start: (trial: boolean, onCompleted?: () => void) =>
      store
        ? buyInStore(onCompleted)
        : chosen &&
          go(
            '/billing/checkout',
            { currency: chosen, interval, ...(trial ? { trial: true } : {}) },
            onCompleted,
          ),
    manage: () => go('/billing/portal'),
    /** The store's own subscriptions page: changing plan and cancelling happen there. */
    manageInStore: (which: 'apple' | 'google') =>
      window.open(storeManageUrl(which), '_blank', 'noopener'),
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
          setError(
            caught instanceof Error
              ? caught.message
              : 'That did not work. Try again.',
          );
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
        .catch((caught: unknown) =>
          setError(
            caught instanceof Error
              ? caught.message
              : 'That did not work. Try again.',
          ),
        )
        .finally(() => setPending(false));
    },
  };
}
