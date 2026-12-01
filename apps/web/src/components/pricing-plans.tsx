'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { useState } from 'react';
import { PLUS_PRICE_DEFAULT, type BillingCurrency, type BillingInterval } from '@life-portal/shared-types';

const SIGN = { usd: '$', eur: '€' } as const;
/** Fixed formatting, so the server and the browser write the same text. */
const price = (cents: number, currency: BillingCurrency) => `${SIGN[currency]}${(cents / 100).toFixed(2)}`;

const FREE = ['Food, training and weight tracking, with your history', 'Barcode scanner and the food database', 'Posts, friends, pages and messages', '3 meal photos read by AI each month', 'AI coach, 5 messages a day', 'Up to 3 pages of your own'];
const PLUS = ['150 meal photos read by AI each month', 'Nutrition labels read from a photo', 'AI coach, 60 messages a day, with memory', 'Up to 10 pages of your own', 'The verified mark, once we have checked your account'];

function Choice<T extends string>({ label, options, value, onChange }: { label: string; options: { value: T; text: string }[]; value: T; onChange: (next: T) => void }) {
  return (
    <span role="radiogroup" aria-label={label} className="inline-flex gap-4">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          onClick={() => onChange(option.value)}
          className={clsx('border-b-2 pb-0.5 text-sm', value === option.value ? 'border-ink font-semibold text-ink' : 'border-transparent text-ink-muted hover:text-ink')}
        >
          {option.text}
        </button>
      ))}
    </span>
  );
}

/**
 * The two plans (LP-96; made plain in LP-97), with monthly or yearly and the currency chosen
 * here. The figures are the app's default prices (`PLUS_PRICE_DEFAULT`), the same ones the Paddle
 * catalogue holds: change them together (docs/modules/billing.md).
 */
export function PricingPlans() {
  const [interval, setInterval] = useState<BillingInterval>('year');
  const [currency, setCurrency] = useState<BillingCurrency>('usd');
  const month = PLUS_PRICE_DEFAULT.month[currency];
  const year = PLUS_PRICE_DEFAULT.year[currency];
  const saving = Math.round((1 - year / (month * 12)) * 100);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-8 gap-y-3 border-b border-border pb-4">
        <Choice
          label="Billing"
          value={interval}
          onChange={setInterval}
          options={[
            { value: 'year', text: `Pay yearly (${saving}% less)` },
            { value: 'month', text: 'Pay monthly' },
          ]}
        />
        <Choice
          label="Currency"
          value={currency}
          onChange={setCurrency}
          options={[
            { value: 'usd', text: 'USD' },
            { value: 'eur', text: 'EUR' },
          ]}
        />
      </div>

      <div className="grid md:grid-cols-2">
        <section aria-label="Free" className="border-b border-border py-8 md:border-b-0 md:border-r md:pr-10">
          <h2 className="text-xl font-semibold">Free</h2>
          <p className="tabular mt-3 text-4xl font-bold tracking-tight">{SIGN[currency]}0</p>
          <p className="mt-1 text-sm text-ink-muted">No card, no time limit.</p>
          <ul className="mt-6 space-y-2 text-sm text-ink-muted">
            {FREE.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <Link href="/register" className="btn-ghost mt-7 px-4 py-2.5">
            Create an account
          </Link>
        </section>

        <section aria-label="Plus" className="py-8 md:pl-10">
          <h2 className="text-xl font-semibold">Plus</h2>
          <p className="mt-3 flex items-baseline gap-2">
            <span className="tabular text-4xl font-bold tracking-tight">{price(interval === 'year' ? year : month, currency)}</span>
            <span className="text-sm text-ink-muted">{interval === 'year' ? 'a year' : 'a month'}</span>
          </p>
          <p className="mt-1 text-sm text-ink-muted">
            {interval === 'year' ? `That is ${price(Math.round(year / 12), currency)} a month. ` : ''}Tax included. The first week is free.
          </p>
          <p className="mt-6 text-sm font-medium">Everything in Free, and:</p>
          <ul className="mt-2 space-y-2 text-sm">
            {PLUS.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <Link href="/login?next=/settings/ai-usage" className="btn-primary mt-7 px-4 py-2.5">
            Try Plus free for a week
          </Link>
        </section>
      </div>
    </div>
  );
}
