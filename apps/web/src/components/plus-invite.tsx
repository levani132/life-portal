'use client';

import Link from 'next/link';
import { Sparkles } from 'lucide-react';
import type { MyPlan } from '@life-portal/shared-types';
import { revalidate } from '../lib/hooks';
import { payingInStore, usePlusCheckout } from '../lib/plus-checkout';
import { ErrorNote } from './ui';
import { TrialCard } from './trial-card';

const longDate = (day: string) =>
  new Date(`${day}T12:00:00`).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'long',
  });

/**
 * The invitation to Plus at the top of Menu (owner, 2026-12-01; LP-92), always there for someone
 * who could take it: the free week while it is unused, the Plus offer once it is, and "Keep Plus"
 * for someone who cancelled and still has time left. A person on Plus that renews sees nothing.
 */
export function PlusInvite({ plan }: { plan: MyPlan }) {
  const checkout = usePlusCheckout();
  const billing = checkout.billing;
  if (plan.trialAvailable && checkout.trialOffered)
    return <TrialCard plan={plan} onStarted={() => void revalidate('/ai/')} />;
  // Past the free week there is something to offer only where Plus can be paid for.
  if (!billing?.available || payingInStore(billing)) return null;
  const subscription = billing.subscription;
  const paying =
    !!subscription &&
    ['active', 'trialing', 'past_due'].includes(subscription.status);
  // In the app a web subscription is neither kept nor managed from here (LP-71).
  if (paying && checkout.store) return null;

  if (
    paying &&
    subscription.endsAtPeriodEnd &&
    subscription.status !== 'past_due'
  ) {
    return (
      <section className="card space-y-2 p-5" aria-label="Keep Plus">
        <p className="flex items-center gap-2 font-semibold">
          <Sparkles size={18} className="text-accent" aria-hidden />{' '}
          {subscription.until
            ? `Plus ends on ${longDate(subscription.until)}`
            : 'Plus is ending'}
        </p>
        <p className="text-sm text-ink-muted">
          You cancelled, so it will not renew. Keep it and nothing changes: it
          renews on that day as before, and nothing is charged now.
        </p>
        {checkout.error && <ErrorNote message={checkout.error} />}
        <button
          type="button"
          className="btn-primary"
          disabled={checkout.pending}
          onClick={checkout.keep}
        >
          {checkout.pending ? 'One moment…' : 'Keep Plus'}
        </button>
      </section>
    );
  }
  if (paying || plan.tier === 'plus') return null;

  const [first, second] = checkout.plans;
  return (
    <section className="card space-y-2 p-5" aria-label="Get Plus">
      <p className="flex items-center gap-2 font-semibold">
        <Sparkles size={18} className="text-accent" aria-hidden /> Get Plus
      </p>
      <p className="text-sm text-ink-muted">
        A photo for every meal, the AI coach every day, more pages and the
        verified mark.
        {first ? ` ${first.label}${second ? `, or ${second.label}` : ''}.` : ''}
      </p>
      <Link href="/settings/ai-usage" className="btn-primary">
        See Plus
      </Link>
    </section>
  );
}
