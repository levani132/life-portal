'use client';

import type { MyPlan } from '@life-portal/shared-types';
import { subscriptionPrice, usePlusCheckout } from '../lib/plus-checkout';
import { PlanPicker } from './plan-picker';

/**
 * LP-69: buying Plus on the web, or managing it. The provider's own pages do the card, invoices
 * and cancelling; Plus turns on when the provider tells the server, and the return from the
 * checkout is the welcome (`plus-welcome.tsx`). Hidden until payments are set up (no keys: nothing to show). While the free week is still
 * unused the trial card above offers it; this card is then the way to pay at once instead.
 */
export function PlusPurchase({ plan }: { plan: MyPlan }) {
  const checkout = usePlusCheckout();
  const { billing, chosen, others, setCurrency, pending, error, start, manage, keep } = checkout;
  // LP-94: the developer and the team are told which payments they are using, and may switch.
  const tester = billing?.tester && (
    <p className="text-[11px] text-ink-faint">
      {billing.tester.environment === 'sandbox' ? 'Test payments (Paddle sandbox): nothing is charged.' : 'Real payments: your card is charged.'}{' '}
      {billing.tester.canSwitch && (
        <button type="button" className="underline" disabled={pending} onClick={() => checkout.useRealPayments(billing.tester!.environment === 'sandbox')}>
          {billing.tester.environment === 'sandbox' ? 'Use real payments' : 'Use test payments'}
        </button>
      )}
    </p>
  );
  if (!billing?.available) return null;
  const subscription = billing.subscription;
  const paying = subscription && ['active', 'trialing', 'past_due'].includes(subscription.status);
  const longDate = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

  // An ended subscription falls through to buying again.
  if (paying && subscription) {
    const price = subscriptionPrice(billing);
    return (
      <section className="card space-y-2 p-5">
        <h2 className="font-semibold">Your subscription</h2>
        <p className="text-sm text-ink-muted">
          {subscription.status === 'past_due'
            ? 'The last payment did not go through. Update your card to keep Plus.'
            : subscription.endsAtPeriodEnd && subscription.until
              ? `Plus ends on ${longDate(subscription.until)} and will not renew.`
              : subscription.status === 'trialing' && subscription.until
                ? `Your free week runs until ${longDate(subscription.until)}. Then Plus is ${price ?? 'billed'}, unless you cancel before that day.`
                : subscription.until
                  ? `Plus renews on ${longDate(subscription.until)}.`
                  : 'Plus is active.'}
        </p>
        {error && <p className="text-sm text-danger">{error}</p>}
        {subscription.endsAtPeriodEnd && subscription.status !== 'past_due' && (
          <button type="button" className="btn-primary mr-2" disabled={pending} onClick={keep}>
            Keep Plus
          </button>
        )}
        <button type="button" className="btn" disabled={pending} onClick={manage}>
          {pending ? 'Opening…' : 'Manage subscription'}
        </button>
        <p className="text-[11px] text-ink-faint">Change your card, see receipts or cancel there.</p>
        {tester}
      </section>
    );
  }
  if (plan.tier === 'plus' && plan.source !== 'trial') return null;
  if (!chosen || !checkout.price) return null;
  const price = checkout.price;
  return (
    <section className="card space-y-3 p-5">
      <h2 className="font-semibold">Plus</h2>
      <ul className="space-y-1 text-sm text-ink-muted">
        <li>A meal photo for every meal, read by the strong model.</li>
        <li>The AI coach every day, with memory.</li>
        <li>Up to 10 pages of your own, instead of 3.</li>
        <li>Cancel any time from here; it runs to the end of the period you paid for.</li>
      </ul>
      <PlanPicker checkout={checkout} />
      {error && <p className="text-sm text-danger">{error}</p>}
      <button type="button" className={plan.trialAvailable ? 'btn' : 'btn-primary'} disabled={pending} onClick={() => start(false)}>
        {pending ? 'Opening…' : plan.trialAvailable ? `Skip the free week · pay ${price} now` : `Get Plus · ${price}`}
      </button>
      {others.map((other) => (
        <button key={other} type="button" className="ml-3 text-xs text-ink-faint underline" onClick={() => setCurrency(other)}>
          Pay in {other.toUpperCase()}
        </button>
      ))}
      <p className="text-[11px] text-ink-faint">
        {billing.provider === 'paddle'
          ? 'The price includes tax. Sold by Paddle, our reseller, who handles payment, tax and receipts; your card never reaches LifePortal.'
          : 'Payments are handled by Stripe; your card never reaches LifePortal.'}
      </p>
      {tester}
    </section>
  );
}
