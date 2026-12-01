'use client';

import clsx from 'clsx';
import type { PlusCheckout } from '../lib/plus-checkout';

/**
 * Monthly or yearly (LP-91). Shown only where there is a choice; the yearly plan says how much
 * less it costs than twelve months.
 */
export function PlanPicker({ checkout }: { checkout: PlusCheckout }) {
  if (checkout.plans.length < 2) return null;
  return (
    <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="How to pay">
      {checkout.plans.map((plan) => {
        const selected = plan.interval === checkout.interval;
        return (
          <button
            key={plan.interval}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => checkout.setInterval(plan.interval)}
            className={clsx('rounded-xl border px-3 py-2 text-left', selected ? 'border-accent-solid bg-accent-solid/10' : 'border-border')}
          >
            <span className="block text-sm font-semibold">{plan.interval === 'year' ? 'Yearly' : 'Monthly'}</span>
            <span className="block text-sm text-ink-muted">{plan.label}</span>
            {plan.interval === 'year' && checkout.yearSaving && <span className="block text-xs text-success">Save {checkout.yearSaving}%</span>}
          </button>
        );
      })}
    </div>
  );
}
