import type { SubscriptionEventKind } from '@life-portal/shared-types';

/** A subscription as the app last saw it: whether it gives Plus, as a trial or paid, until when. */
export interface SubscriptionSnapshot {
  paid: boolean;
  trial: boolean;
  until?: string;
  /** Cancelled, running to the end of what was paid. */
  endsAtPeriodEnd?: boolean;
}

/**
 * Spec 059: what changed between two readings of one subscription, as events to count. A trial
 * starts, becomes paid (or a subscription is paid straight away), renews (paid on, a later end),
 * is cancelled (set to end at the period's end) or ends. Pure; refunds are told by the provider.
 */
export function subscriptionEvents(before: SubscriptionSnapshot | undefined, after: SubscriptionSnapshot): SubscriptionEventKind[] {
  const events: SubscriptionEventKind[] = [];
  const was = before ?? { paid: false, trial: false };
  if (!was.paid && after.paid) events.push(after.trial ? 'trial' : 'paid');
  else if (was.paid && after.paid) {
    if (was.trial && !after.trial) events.push('paid');
    else if (!was.trial && !after.trial && after.until && was.until && after.until > was.until) events.push('renewal');
  }
  if (after.paid && after.endsAtPeriodEnd && !was.endsAtPeriodEnd) events.push('cancelled');
  if (was.paid && !after.paid) events.push('ended');
  return events;
}
