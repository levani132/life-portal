'use client';

import clsx from 'clsx';
import { AI_TIERS, AI_TIER_LABELS, MEAL_GUESS_MODELS, type AiEconomics, type PortalState } from '@life-portal/shared-types';
import { AppShell } from '../../../components/app-shell';
import { PageHeader } from '../../../components/page-header';
import { ErrorNote, Spinner } from '../../../components/ui';
import { useApi } from '../../../lib/hooks';
import { todayLocal } from '../../../lib/local-day';

export default function AiEconomicsPage() {
  return (
    <AppShell>
      <Economics />
    </AppShell>
  );
}

const dollars = (micros: number) => `$${(micros / 1_000_000).toFixed(2)}`;
const cents = (value: number) => `$${(value / 100).toFixed(2)}`;
const percent = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : '–');
const modelLabel = (id: string) => MEAL_GUESS_MODELS.find((model) => model.id === id)?.label ?? id;

/**
 * Spec 053 (LP-65): this month's AI in money, for the developer. Revenue is estimated from paying
 * people and the price in AI settings (Stripe will give the real figure); AI cost is what our calls
 * recorded (each provider's own bill is the truth). People are listed here only, for a look.
 */
function Economics() {
  const portal = useApi<PortalState>('/portal');
  const developer = portal.data?.cohort === 'developer';
  const data = useApi<AiEconomics>(developer ? `/ai/admin/economics?today=${todayLocal()}` : null).data;
  if (!portal.data) return <Spinner />;
  if (!developer) return <ErrorNote message="AI economics is for the developer." />;
  if (!data) return <Spinner />;
  const totalCost = data.tiers.reduce((sum, tier) => sum + tier.photoCostMicros + tier.chatCostMicros, 0);
  const totalRevenue = data.tiers.reduce((sum, tier) => sum + tier.revenueCents, 0);
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <PageHeader title="AI economics" />
      <section className="card space-y-3 p-5">
        <h2 className="font-semibold">{data.month}</h2>
        <p className="text-sm text-ink-muted">
          Estimated revenue {cents(totalRevenue)} · recorded AI cost {dollars(totalCost)} · Anthropic {dollars(data.providers.anthropic)} · OpenAI {dollars(data.providers.openai)}
        </p>
        <div className="overflow-x-auto" data-no-tab-swipe>
          <table className="w-full min-w-[48rem] text-sm">
            <thead className="text-left text-xs text-ink-faint">
              <tr>
                <th className="py-1 font-medium">Tier</th>
                <th className="py-1 text-right font-medium">People</th>
                <th className="py-1 text-right font-medium">Used AI</th>
                <th className="py-1 text-right font-medium">Paying</th>
                <th className="py-1 text-right font-medium">Revenue</th>
                <th className="py-1 text-right font-medium">Photos</th>
                <th className="py-1 text-right font-medium">Chat</th>
                <th className="py-1 text-right font-medium">Head coach</th>
                <th className="py-1 text-right font-medium">Assistant</th>
                <th className="py-1 text-right font-medium">Average</th>
                <th className="py-1 text-right font-medium">Top 5%</th>
              </tr>
            </thead>
            <tbody>
              {data.tiers.map((row) => (
                <tr key={row.tier} className="border-t border-border">
                  <td className="py-1.5">{AI_TIER_LABELS[row.tier]}</td>
                  <td className="tabular py-1.5 text-right">{row.people}</td>
                  <td className="tabular py-1.5 text-right">{row.active}</td>
                  <td className="tabular py-1.5 text-right">{row.paying}</td>
                  <td className="tabular py-1.5 text-right">{cents(row.revenueCents)}</td>
                  <td className="tabular py-1.5 text-right">{dollars(row.photoCostMicros)}</td>
                  <td className="tabular py-1.5 text-right">{dollars(row.chatCostMicros)}</td>
                  <td className="tabular py-1.5 text-right">{dollars(row.headCostMicros ?? 0)}</td>
                  <td className="tabular py-1.5 text-right">{dollars(row.assistantCostMicros ?? 0)}</td>
                  <td className="tabular py-1.5 text-right">{dollars(row.averageCostMicros)}</td>
                  <td className="tabular py-1.5 text-right">{dollars(row.worst5CostMicros)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-[11px] text-ink-faint">
          Revenue is estimated (price less card or store fees) until payments exist; costs are what our calls recorded at the listed prices. Check them against each provider’s own usage page.
        </p>
      </section>

      <section className="card space-y-2 p-5">
        <h2 className="font-semibold">Quality: how often people change the meal guess</h2>
        {data.quality.length === 0 ? (
          <p className="text-sm text-ink-muted">No logged meal guesses this month yet.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-ink-faint">
              <tr>
                <th className="py-1 font-medium">Model</th>
                <th className="py-1 text-right font-medium">Logged</th>
                <th className="py-1 text-right font-medium">Items removed</th>
                <th className="py-1 text-right font-medium">Amounts changed</th>
              </tr>
            </thead>
            <tbody>
              {data.quality.map((row) => (
                <tr key={row.model} className="border-t border-border">
                  <td className="py-1.5">{modelLabel(row.model)}</td>
                  <td className="tabular py-1.5 text-right">{row.guesses}</td>
                  <td className="tabular py-1.5 text-right">{percent(row.itemsRemoved, row.itemsShown)}</td>
                  <td className="tabular py-1.5 text-right">{percent(row.amountsChanged, row.itemsShown)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card space-y-2 p-5" aria-label="Many photos in a day">
        <h2 className="font-semibold">Reached the daily photo stop</h2>
        <p className="text-xs text-ink-faint">
          The last 30 days, at {AI_TIERS.map((tier) => `${data.photoStopPerDay?.[tier] ?? '–'} a day on ${AI_TIER_LABELS[tier]}`).join(', ')}. Their photos paused until the next day; nothing else is blocked.
        </p>
        {(data.photoFlags ?? []).length === 0 ? (
          <p className="text-sm text-ink-muted">Nobody.</p>
        ) : (
          <ul className="divide-y divide-border text-sm">
            {data.photoFlags.map((flag) => (
              <li key={`${flag.userId}-${flag.day}`} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
                <span className="min-w-0">
                  <span className="font-medium">{flag.name}</span>
                  <span className="ml-2 text-xs text-ink-faint">{AI_TIER_LABELS[flag.tier]}</span>
                </span>
                <span className="tabular text-xs text-ink-muted">
                  {flag.day} · {flag.photos} photos
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card space-y-2 p-5">
        <h2 className="font-semibold">People worth a look</h2>
        {data.people.length === 0 ? (
          <p className="text-sm text-ink-muted">Nobody has used AI this month yet.</p>
        ) : (
          <ul className="divide-y divide-border text-sm">
            {data.people.map((person) => (
              <li key={person.userId} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
                <span className="min-w-0">
                  <span className="font-medium">{person.name}</span>
                  <span className="ml-2 text-xs text-ink-faint">{AI_TIER_LABELS[person.tier]}</span>
                  {person.flags.map((flag) => (
                    <span key={flag} className={clsx('ml-2 rounded-full px-1.5 py-0.5 text-[11px] font-semibold', 'bg-warning-solid/15 text-warning')}>
                      {flag}
                    </span>
                  ))}
                </span>
                <span className="tabular text-xs text-ink-muted">
                  {dollars(person.costMicros)} · {person.photos} photos · {person.chatMessages} messages{person.failures ? ` · ${person.failures} failed` : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
