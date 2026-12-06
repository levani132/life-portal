'use client';

import Link from 'next/link';
import { isNativeApp } from '../lib/native';
import type { MyPlan } from '@life-portal/shared-types';
import {
  payingInStore,
  storeName,
  storeShortName,
  subscriptionPrice,
  usePlusCheckout,
  type PlusCheckout,
} from '../lib/plus-checkout';
import { PlanPicker } from './plan-picker';

const longDate = (day: string) =>
  new Date(`${day}T12:00:00`).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

/**
 * LP-71: what the stores require next to a subscription in an app (App Store guideline 3.1.2):
 * how it renews and where to cancel, the terms and privacy policy, and a way to restore a
 * purchase made on this Apple ID or Google account.
 */
export function StoreFinePrint({ checkout }: { checkout: PlusCheckout }) {
  if (!checkout.store) return null;
  const where = storeName();
  return (
    <div className="space-y-1">
      <p className="text-[11px] text-ink-faint">
        Paid through {where} and charged to your{' '}
        {where === 'Google Play' ? 'Google' : 'Apple'} account when you confirm
        {checkout.storeTrialDays ? ', or when the free trial ends' : ''}. It
        renews automatically at the same price unless you cancel at least 24
        hours before the period ends, in your {storeShortName()} subscriptions.
        By subscribing you accept the{' '}
        <Link href="/terms" className="underline">
          Terms
        </Link>{' '}
        and the{' '}
        <Link href="/privacy" className="underline">
          Privacy Policy
        </Link>
        .
      </p>
      <button
        type="button"
        className="text-[11px] text-ink-faint underline"
        disabled={checkout.pending}
        onClick={checkout.restore}
      >
        Restore purchases
      </button>
    </div>
  );
}

/**
 * LP-69: buying Plus on the web, or managing it. The provider's own pages do the card, invoices
 * and cancelling; Plus turns on when the provider tells the server, and the return from the
 * checkout is the welcome (`plus-welcome.tsx`). Hidden until payments are set up (no keys: nothing to show). While the free week is still
 * unused the trial card above offers it; this card is then the way to pay at once instead.
 */
export function PlusPurchase({
  plan,
  onBought,
}: {
  plan: MyPlan;
  onBought?: () => void;
}) {
  const checkout = usePlusCheckout();
  const {
    billing,
    chosen,
    others,
    setCurrency,
    pending,
    error,
    start,
    manage,
    keep,
  } = checkout;
  // LP-94: the developer and the team are told which payments they are using, and may switch.
  const tester = billing?.tester && (
    <p className="text-[11px] text-ink-faint">
      {billing.tester.environment === 'sandbox'
        ? 'Test payments (Paddle sandbox): nothing is charged.'
        : 'Real payments: your card is charged.'}{' '}
      {billing.tester.canSwitch && (
        <button
          type="button"
          className="underline"
          disabled={pending}
          onClick={() =>
            checkout.useRealPayments(billing.tester!.environment === 'sandbox')
          }
        >
          {billing.tester.environment === 'sandbox'
            ? 'Use real payments'
            : 'Use test payments'}
        </button>
      )}
    </p>
  );
  // LP-71: Plus bought in an app is managed in that store, wherever this page is open.
  const inStore = payingInStore(billing);
  if (inStore) {
    const where = storeName(inStore.store);
    return (
      <section className="card space-y-2 p-5">
        <h2 className="font-semibold">Your subscription</h2>
        <p className="text-sm text-ink-muted">
          {inStore.status === 'past_due'
            ? `The last payment did not go through. Update your payment details in ${where} to keep Plus.`
            : inStore.endsAtPeriodEnd && inStore.until
              ? `Plus ends on ${longDate(inStore.until)} and will not renew.`
              : inStore.status === 'trialing' && inStore.until
                ? `Your free trial runs until ${longDate(inStore.until)}. Then it renews, unless you cancel before that day.`
                : inStore.until
                  ? `Plus renews on ${longDate(inStore.until)}.`
                  : 'Plus is active.'}
        </p>
        {error && <p className="text-sm text-danger">{error}</p>}
        {checkout.store ? (
          <button
            type="button"
            className="btn"
            onClick={() => checkout.manageInStore(inStore.store)}
          >
            Manage in {where}
          </button>
        ) : (
          <p className="text-[11px] text-ink-faint">
            You subscribed in the{' '}
            {inStore.store === 'apple' ? 'iPhone' : 'Android'} app: change or
            cancel it in {where} on that phone.
          </p>
        )}
        {checkout.store && (
          <p className="text-[11px] text-ink-faint">
            Change your plan or cancel there.
          </p>
        )}
      </section>
    );
  }
  // LP-71: in an app, a web subscription is described, never managed, whether or not the app can
  // sell; "Restore purchases" cannot find it (it is not the store's).
  const web = billing?.subscription;
  if (
    isNativeApp() &&
    web &&
    ['active', 'trialing', 'past_due'].includes(web.status)
  ) {
    return (
      <section className="card space-y-2 p-5">
        <h2 className="font-semibold">Your subscription</h2>
        <p className="text-sm text-ink-muted">
          {web.endsAtPeriodEnd && web.until
            ? `Plus ends on ${longDate(web.until)} and will not renew.`
            : web.until
              ? `Plus renews on ${longDate(web.until)}.`
              : 'Plus is active.'}
        </p>
        <p className="text-[11px] text-ink-faint">
          You subscribed on the web, so it is managed there.
        </p>
      </section>
    );
  }
  if (!billing?.available) return null;
  const subscription = billing.subscription;
  const paying =
    subscription &&
    ['active', 'trialing', 'past_due'].includes(subscription.status);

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
        {checkout.store ? (
          // Bought on the web: the app neither manages nor links to a payment outside the store.
          <p className="text-[11px] text-ink-faint">
            You subscribed on the web, so it is managed there.
          </p>
        ) : (
          <>
            {error && <p className="text-sm text-danger">{error}</p>}
            {subscription.endsAtPeriodEnd &&
              subscription.status !== 'past_due' && (
                <button
                  type="button"
                  className="btn-primary mr-2"
                  disabled={pending}
                  onClick={keep}
                >
                  Keep Plus
                </button>
              )}
            <button
              type="button"
              className="btn"
              disabled={pending}
              onClick={manage}
            >
              {pending ? 'Opening…' : 'Manage subscription'}
            </button>
            <p className="text-[11px] text-ink-faint">
              Change your card, see receipts or cancel there.
            </p>
            {tester}
          </>
        )}
      </section>
    );
  }
  if (plan.tier === 'plus' && plan.source !== 'trial') return null;
  if (!checkout.price || (!checkout.store && !chosen)) return null;
  // In the app the free week is the trial card's (the store applies it to any purchase).
  if (checkout.store && plan.trialAvailable && checkout.trialOffered)
    return null;
  const price = checkout.price;
  // Apple gives one free trial per Apple ID and subscription group, monthly and yearly together.
  // When this account's free week is already used (our record, from the store's own word), the
  // button never promises one, even when the store's eligibility check does not answer.
  const storeTrial = checkout.store && plan.trialAvailable ? checkout.storeTrialDays : undefined;
  return (
    <section className="card space-y-3 p-5">
      <h2 className="font-semibold">Plus</h2>
      <ul className="space-y-1 text-sm text-ink-muted">
        <li>A meal photo for every meal, read by the strong model.</li>
        <li>The AI coach every day, with memory.</li>
        <li>Up to 10 pages of your own, instead of 3.</li>
        <li>
          {checkout.store
            ? `Cancel any time in ${storeName()}`
            : 'Cancel any time from here'}
          ; it runs to the end of the period you paid for.
        </li>
      </ul>
      <PlanPicker checkout={checkout} />
      {error && <p className="text-sm text-danger">{error}</p>}
      <button
        type="button"
        className={
          plan.trialAvailable && !checkout.store ? 'btn' : 'btn-primary'
        }
        disabled={pending}
        onClick={() => start(false, onBought)}
      >
        {pending
          ? 'Opening…'
          : storeTrial
            ? `Try ${storeTrial} days free, then ${price}`
            : plan.trialAvailable && !checkout.store
              ? `Skip the free week · pay ${price} now`
              : `Get Plus · ${price}`}
      </button>
      {others.map((other) => (
        <button
          key={other}
          type="button"
          className="ml-3 text-xs text-ink-faint underline"
          onClick={() => setCurrency(other)}
        >
          Pay in {other.toUpperCase()}
        </button>
      ))}
      <StoreFinePrint checkout={checkout} />
      {!checkout.store && (
        <p className="text-[11px] text-ink-faint">
          {billing.provider === 'paddle'
            ? 'The price includes tax. Sold by Paddle, our reseller, who handles payment, tax and receipts; your card never reaches LifePortal.'
            : 'Payments are handled by Stripe; your card never reaches LifePortal.'}
        </p>
      )}
      {!checkout.store && tester}
    </section>
  );
}
