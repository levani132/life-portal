'use client';

import { useState } from 'react';
import type { BillingCurrency, BillingStatus, MyPlan } from '@life-portal/shared-types';
import { api } from '../lib/api';
import { useApi } from '../lib/hooks';

const money = (cents: number, currency: BillingCurrency) =>
  new Intl.NumberFormat(undefined, { style: 'currency', currency: currency.toUpperCase(), minimumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);

/** A guess at the person's currency from their time zone: euro in Europe, dollars elsewhere. */
function likelyCurrency(prices: BillingStatus['prices']): BillingCurrency | undefined {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
  const preferred: BillingCurrency = zone.startsWith('Europe/') ? 'eur' : 'usd';
  return prices[preferred] != null ? preferred : (Object.keys(prices)[0] as BillingCurrency | undefined);
}

/**
 * LP-69: buying Plus on the web, or managing it. Stripe's own pages do the card, invoices and
 * cancelling; Plus turns on when Stripe tells the server, so the return page only says so.
 * Hidden until payments are set up (no Stripe keys: nothing to show).
 */
export function PlusPurchase({ plan, returned }: { plan: MyPlan; returned: boolean }) {
  const billing = useApi<BillingStatus>('/billing', { refreshInterval: returned ? 3000 : 0 }).data;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currency, setCurrency] = useState<BillingCurrency | undefined>(undefined);
  if (!billing?.available) return null;
  const chosen = currency ?? likelyCurrency(billing.prices);
  const go = (path: string, body?: unknown) => {
    setPending(true);
    setError(null);
    api
      .post<{ url: string }>(path, body)
      .then(({ url }) => window.location.assign(url))
      .catch((caught: unknown) => {
        setError(caught instanceof Error ? caught.message : 'That did not work. Try again.');
        setPending(false);
      });
  };
  const subscription = billing.subscription;
  const paying = subscription && ['active', 'trialing', 'past_due'].includes(subscription.status);
  const longDate = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

  // An ended subscription falls through to buying again.
  if (paying && subscription) {
    return (
      <section className="card space-y-2 p-5">
        <h2 className="font-semibold">Your subscription</h2>
        <p className="text-sm text-ink-muted">
          {subscription.status === 'past_due'
            ? 'The last payment did not go through. Update your card to keep Plus.'
            : subscription.endsAtPeriodEnd && subscription.until
              ? `Plus ends on ${longDate(subscription.until)} and will not renew.`
              : subscription.until
                ? `Plus renews on ${longDate(subscription.until)}.`
                : 'Plus is active.'}
        </p>
        {error && <p className="text-sm text-danger">{error}</p>}
        <button type="button" className="btn" disabled={pending} onClick={() => go('/billing/portal')}>
          {pending ? 'Opening…' : 'Manage subscription'}
        </button>
      </section>
    );
  }
  if (plan.tier === 'plus' && plan.source !== 'trial') return null;
  if (returned) {
    return <p className="card p-5 text-sm text-ink-muted">Thank you. Plus turns on as soon as the payment is confirmed, usually within a few seconds.</p>;
  }
  if (!chosen) return null;
  const others = (Object.keys(billing.prices) as BillingCurrency[]).filter((each) => each !== chosen);
  return (
    <section className="card space-y-3 p-5">
      <h2 className="font-semibold">Plus</h2>
      <ul className="space-y-1 text-sm text-ink-muted">
        <li>A meal photo for every meal, read by the strong model.</li>
        <li>The AI coach every day, with memory.</li>
        <li>Cancel any time from here; it runs to the end of the month you paid for.</li>
      </ul>
      {error && <p className="text-sm text-danger">{error}</p>}
      <button type="button" className="btn-primary" disabled={pending} onClick={() => go('/billing/checkout', { currency: chosen })}>
        {pending ? 'Opening…' : `Get Plus · ${money(billing.prices[chosen]!, chosen)} a month`}
      </button>
      {others.map((other) => (
        <button key={other} type="button" className="ml-3 text-xs text-ink-faint underline" onClick={() => setCurrency(other)}>
          Pay in {other.toUpperCase()}
        </button>
      ))}
      <p className="text-[11px] text-ink-faint">Payments are handled by Stripe; your card never reaches LifePortal.</p>
    </section>
  );
}
