'use client';

import { Sparkles } from 'lucide-react';
import type { MyPlan } from '@life-portal/shared-types';
import { api } from '../lib/api';
import { useAction } from '../lib/hooks';
import { todayLocal } from '../lib/local-day';
import {
  storeName,
  storeShortName,
  usePlusCheckout,
  type PlusCheckout,
} from '../lib/plus-checkout';
import { PlanPicker } from './plan-picker';
import { StoreFinePrint } from './plus-purchase';
import { ErrorNote } from './ui';

/**
 * What the free week costs and how it ends, said before the button (owner, 2026-12-01): once
 * payments are set up it takes a card and becomes Plus unless cancelled; until then it takes
 * nothing and renews nothing.
 */
export function trialTerms(
  days: number,
  price: string | undefined,
  store?: string,
): string {
  if (store && price)
    return `${days} days free, then Plus at ${price}, renewing automatically unless you cancel at least a day before the trial ends, in your ${store} subscriptions. Cancel in time and you pay nothing.`;
  return price
    ? `${days} days free. It needs a card: after the ${days} days it becomes Plus at ${price}, unless you cancel before then in Menu → AI this month. Cancel in time and you pay nothing.`
    : `${days} days, no card, nothing renews: afterwards you are simply back on Free.`;
}

/** The free week's terms as this checkout offers them: the store's trial in the app (LP-71). */
export function checkoutTrialTerms(
  checkout: PlusCheckout,
  days: number,
): string {
  const withCard = !!checkout.billing?.available;
  const price = withCard ? checkout.price : undefined;
  return checkout.store
    ? trialTerms(checkout.storeTrialDays ?? days, price, storeShortName())
    : trialTerms(days, price);
}

/** The opt-in free week: never pushed. With payments set up it starts in the checkout, with a card. */
export function TrialCard({
  plan,
  onStarted,
  onDismiss,
}: {
  plan: MyPlan;
  onStarted: () => void;
  onDismiss?: () => void;
}) {
  const action = useAction();
  const checkout = usePlusCheckout();
  const withCard = !!checkout.billing?.available;
  const price = withCard ? checkout.price : undefined;
  const error = action.error ?? checkout.error;
  // In the app the store decides who gets its free trial: without it, there is no free week to offer.
  if (checkout.settled && !checkout.trialOffered) return null;
  return (
    <section className="card space-y-2 p-5" aria-label="Free week of Plus">
      <p className="flex items-center gap-2 font-semibold">
        <Sparkles size={18} className="text-accent" aria-hidden /> A free week
        of Plus is waiting
      </p>
      <p className="text-sm text-ink-muted">
        Meal photos with every meal and the AI chat.{' '}
        {checkout.settled ? checkoutTrialTerms(checkout, plan.trialDays) : ''}
      </p>
      {withCard && <PlanPicker checkout={checkout} />}
      {error && <ErrorNote message={error} />}
      <div className="flex gap-2">
        <button
          type="button"
          className="btn-primary"
          disabled={
            action.pending ||
            checkout.pending ||
            !checkout.settled ||
            (withCard && !price)
          }
          onClick={() => {
            if (withCard) return void checkout.start(true);
            void action.run(async () => {
              await api.post(`/ai/plan/trial?today=${todayLocal()}`);
              onStarted();
            });
          }}
        >
          {checkout.pending ? 'Opening…' : 'Start my free week'}
        </button>
        {onDismiss && (
          <button type="button" className="btn-ghost" onClick={onDismiss}>
            Not now
          </button>
        )}
      </div>
      <StoreFinePrint checkout={checkout} />
    </section>
  );
}
