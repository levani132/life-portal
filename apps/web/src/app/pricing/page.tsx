import type { Metadata } from 'next';
import Link from 'next/link';
import { Check, Minus } from 'lucide-react';
import { LandingFooter, PublicHeader } from '../../components/landing';
import { PricingPlans } from '../../components/pricing-plans';
import { APP_WORDMARK, SUPPORT_EMAIL } from '../../lib/brand';

export const metadata: Metadata = {
  title: `Pricing · ${APP_WORDMARK}`,
  description: `${APP_WORDMARK} is free to use. Plus adds more of the AI: a meal photo for every meal and the AI coach every day.`,
};

/** What each plan has, row by row. `true` is a tick, `false` a dash, text is the amount. */
const ROWS: { group: string; rows: { label: string; free: string | boolean; plus: string | boolean }[] }[] = [
  {
    group: 'Tracking',
    rows: [
      { label: 'Food, training and weight, with your history', free: true, plus: true },
      { label: 'Barcode scanner and food database', free: true, plus: true },
      { label: 'Workout plans, records and rest timer', free: true, plus: true },
    ],
  },
  {
    group: 'AI',
    rows: [
      { label: 'Meals read from a photo', free: '3 a month', plus: '150 a month' },
      { label: 'Nutrition labels read from a photo', free: false, plus: true },
      { label: 'AI coach', free: '5 messages a day', plus: '60 messages a day' },
      { label: 'The coach remembers what matters to you', free: false, plus: true },
    ],
  },
  {
    group: 'Sharing',
    rows: [
      { label: 'Posts, friends and messages', free: true, plus: true },
      { label: 'Pages of your own', free: 'Up to 3', plus: 'Up to 10' },
      { label: 'The verified mark, after a check', free: false, plus: true },
    ],
  },
];

const QUESTIONS = [
  {
    q: 'How does the free week work?',
    a: 'You choose monthly or yearly and give a card. Nothing is charged for seven days. If you cancel before the week ends you pay nothing; otherwise the first month or year is charged when it ends. Each account gets one free week.',
  },
  { q: 'Can I pay without the free week?', a: 'Yes. Skip it and Plus starts, and is charged, straight away.' },
  {
    q: 'How do I cancel?',
    a: 'In the app: Menu → AI this month → Manage subscription. Plus then runs to the end of the month or year you paid for and does not renew. You keep everything you logged, and you can take the cancellation back until it ends.',
  },
  { q: 'Can I get my money back?', a: 'Yes: a full refund within 14 days of your first payment, no reason needed.' },
  { q: 'Is tax included?', a: 'Yes. The price you see includes VAT or sales tax for your country, where it applies.' },
  { q: 'What happens to my data if I stop paying?', a: 'Nothing is deleted. You go back to Free, with all your food, training and posts where they were.' },
];

function Cell({ value, strong }: { value: string | boolean; strong?: boolean }) {
  if (value === true) return <Check size={16} className={strong ? 'text-ink' : 'text-ink-faint'} aria-label="Included" />;
  if (value === false) return <Minus size={16} className="text-ink-faint/60" aria-label="Not included" />;
  return <span className={strong ? 'font-semibold text-ink' : 'text-ink-muted'}>{value}</span>;
}

/**
 * The public price list (owner, 2026-12-01; rebuilt in LP-96): readable without an account, as a
 * buyer and Paddle's review need. The allowances are the starting AI settings
 * (`defaultAiSettings()`) and the prices are `PLUS_PRICE_DEFAULT`, the same as the Paddle
 * catalogue: change this page in the same change as either (docs/modules/billing.md).
 */
export default function PricingPage() {
  return (
    <div className="mx-auto max-w-4xl px-5 pt-[var(--top-chrome)]">
      <PublicHeader />

      <section className="pb-8 pt-10 sm:pt-14">
        <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">Pricing</h1>
        <p className="mt-4 max-w-2xl text-base leading-relaxed text-ink-muted">
          {APP_WORDMARK} is free to use: tracking, sharing and messages cost nothing. Plus is an optional subscription for people who want the AI to read
          every meal and to talk to the coach every day.
        </p>
      </section>

      <PricingPlans />

      <section className="border-t border-border py-10" aria-label="Compare the plans">
        <h2 className="text-xl font-semibold">What each plan includes</h2>
        <table className="mt-5 w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left">
              <th scope="col" className="py-2 font-normal text-ink-faint">
                <span className="sr-only">Feature</span>
              </th>
              <th scope="col" className="w-[24%] py-2 font-semibold">
                Free
              </th>
              <th scope="col" className="w-[24%] py-2 font-semibold">
                Plus
              </th>
            </tr>
          </thead>
          {ROWS.map((group) => (
            <tbody key={group.group}>
              <tr>
                <th scope="colgroup" colSpan={3} className="pb-1 pt-5 text-left text-xs font-semibold uppercase tracking-wide text-ink-faint">
                  {group.group}
                </th>
              </tr>
              {group.rows.map((row) => (
                <tr key={row.label} className="border-b border-border/60 align-top">
                  <th scope="row" className="py-2.5 pr-4 text-left font-normal">
                    {row.label}
                  </th>
                  <td className="py-2.5 pr-2">
                    <Cell value={row.free} />
                  </td>
                  <td className="py-2.5">
                    <Cell value={row.plus} strong />
                  </td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
        <p className="mt-3 text-xs text-ink-faint">Answering the AI&rsquo;s questions about a meal never counts against your photos.</p>
      </section>

      <section className="border-t border-border py-10" aria-label="Questions">
        <h2 className="text-xl font-semibold">Questions</h2>
        <dl className="mt-5 grid gap-x-10 gap-y-6 md:grid-cols-2">
          {QUESTIONS.map((item) => (
            <div key={item.q}>
              <dt className="font-medium">{item.q}</dt>
              <dd className="mt-1 text-sm leading-relaxed text-ink-muted">{item.a}</dd>
            </div>
          ))}
        </dl>
      </section>

      <p className="border-t border-border py-8 text-xs leading-relaxed text-ink-faint">
        Our order process is conducted by our online reseller Paddle.com, the Merchant of Record for all our orders. See{' '}
        <Link href="/refunds" className="text-accent hover:underline">
          Refunds and cancelling
        </Link>
        , the{' '}
        <Link href="/terms" className="text-accent hover:underline">
          Terms
        </Link>{' '}
        (section 7) and the{' '}
        <Link href="/privacy" className="text-accent hover:underline">
          Privacy Policy
        </Link>
        . Questions: <a href={`mailto:${SUPPORT_EMAIL}`} className="text-accent hover:underline">{SUPPORT_EMAIL}</a>.
      </p>

      <LandingFooter />
    </div>
  );
}
