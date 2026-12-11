'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { useState } from 'react';
import { Check, Sparkles } from 'lucide-react';
import { PLUS_PRICE_DEFAULT, type BillingCurrency, type BillingInterval } from '@life-portal/shared-types';

const SIGN = { usd: '$', eur: '€' } as const;
/** Fixed formatting, so the server and the browser write the same text. */
const price = (cents: number, currency: BillingCurrency) => `${SIGN[currency]}${(cents / 100).toFixed(2)}`;

const FREE = ['Food, training and weight tracking, with your history', 'Barcode scanner and the world food database', 'Posts, friends, pages and messages', '3 AI meal photos a month', 'AI coach: the assistant coach, a few messages a month', 'Up to 3 pages of your own'];
const PLUS = [
  'Everything in Free',
  'AI meal photos for every meal, with no monthly or daily limit',
  'Nutrition labels read from a photo',
  'Head coach and assistant coach, with memory: 400 credits a month',
  'Up to 10 pages of your own',
  'The verified mark, once we have checked your account',
];

/**
 * The two plans (LP-96), with monthly or yearly and the currency chosen here. The figures are the
 * app's default prices (`PLUS_PRICE_DEFAULT`), the same ones the Paddle catalogue holds: change
 * them together (docs/modules/billing.md).
 */
export function PricingPlans() {
  const [interval, setInterval] = useState<BillingInterval>('year');
  const [currency, setCurrency] = useState<BillingCurrency>('usd');
  const month = PLUS_PRICE_DEFAULT.month[currency];
  const year = PLUS_PRICE_DEFAULT.year[currency];
  const saving = Math.round((1 - year / (month * 12)) * 100);
  const perMonth = interval === 'year' ? Math.round(year / 12) : month;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-center gap-3">
        <div className="inline-flex rounded-full border border-border bg-surface-raised p-1" role="radiogroup" aria-label="Billing">
          {(['year', 'month'] as const).map((each) => (
            <button
              key={each}
              type="button"
              role="radio"
              aria-checked={interval === each}
              onClick={() => setInterval(each)}
              className={clsx('rounded-full px-4 py-1.5 text-sm font-medium transition', interval === each ? 'bg-accent-solid text-on-accent' : 'text-ink-muted hover:text-ink')}
            >
              {each === 'year' ? 'Yearly' : 'Monthly'}
              {each === 'year' && <span className={clsx('ml-1.5 text-xs', interval === 'year' ? 'text-on-accent' : 'text-success')}>save {saving}%</span>}
            </button>
          ))}
        </div>
        <div className="inline-flex rounded-full border border-border bg-surface-raised p-1" role="radiogroup" aria-label="Currency">
          {(['usd', 'eur'] as const).map((each) => (
            <button
              key={each}
              type="button"
              role="radio"
              aria-checked={currency === each}
              onClick={() => setCurrency(each)}
              className={clsx('rounded-full px-3 py-1.5 text-sm font-medium transition', currency === each ? 'bg-ink/10 text-ink' : 'text-ink-muted hover:text-ink')}
            >
              {each.toUpperCase()}
            </button>
          ))}
        </div>
      </div>

      <div className="mx-auto mt-8 grid max-w-4xl gap-5 md:grid-cols-2">
        <section className="card flex flex-col p-6 sm:p-7" aria-label="Free">
          <h2 className="text-lg font-semibold">Free</h2>
          <p className="mt-1 text-sm text-ink-muted">Everything you need to track and share.</p>
          <p className="mt-5 flex items-baseline gap-1.5">
            <span className="tabular text-5xl font-bold tracking-tight">{SIGN[currency]}0</span>
            <span className="text-sm text-ink-muted">for as long as you like</span>
          </p>
          <p className="mt-1 h-5 text-xs text-ink-faint">No card needed.</p>
          <Link href="/register" className="btn-ghost mt-5 w-full py-2.5">
            Create a free account
          </Link>
          <ul className="mt-6 space-y-2.5 text-sm">
            {FREE.map((line) => (
              <li key={line} className="flex items-start gap-2.5">
                <Check size={16} className="mt-0.5 shrink-0 text-ink-faint" aria-hidden />
                <span className="text-ink-muted">{line}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="relative flex flex-col rounded-xl border-2 border-accent-solid bg-surface-raised p-6 shadow-[0_24px_60px_-28px_rgb(var(--accent-solid)/0.6)] sm:p-7" aria-label="Plus">
          <p className="absolute -top-3 left-6 inline-flex items-center gap-1 rounded-full bg-accent-solid px-3 py-1 text-xs font-semibold text-on-accent">
            <Sparkles size={12} aria-hidden /> First week free
          </p>
          <h2 className="text-lg font-semibold">Plus</h2>
          <p className="mt-1 text-sm text-ink-muted">More of the AI, every day.</p>
          <p className="mt-5 flex items-baseline gap-1.5">
            <span className="tabular text-5xl font-bold tracking-tight">{price(perMonth, currency)}</span>
            <span className="text-sm text-ink-muted">a month</span>
          </p>
          <p className="mt-1 h-5 text-xs text-ink-faint">
            {interval === 'year' ? `Billed ${price(year, currency)} once a year. Tax included.` : 'Billed every month. Tax included.'}
          </p>
          <Link href="/login?next=/settings/ai-usage" className="btn-primary mt-5 w-full py-2.5">
            Start your free week
          </Link>
          <ul className="mt-6 space-y-2.5 text-sm">
            {PLUS.map((line) => (
              <li key={line} className="flex items-start gap-2.5">
                <Check size={16} className="mt-0.5 shrink-0 text-accent" aria-hidden />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
