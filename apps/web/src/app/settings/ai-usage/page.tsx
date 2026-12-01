'use client';

import { AI_TIER_LABELS, type AiUsageMe } from '@life-portal/shared-types';
import { AppShell } from '../../../components/app-shell';
import { PageHeader } from '../../../components/page-header';
import { PlusPurchase } from '../../../components/plus-purchase';
import { PlusWelcome } from '../../../components/plus-welcome';
import { TrialCard } from '../../../components/trial-card';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { ErrorNote, Spinner } from '../../../components/ui';
import { revalidate, useApi } from '../../../lib/hooks';
import { todayLocal } from '../../../lib/local-day';

export default function AiUsagePage() {
  return (
    <AppShell>
      <Suspense>
        <Usage />
      </Suspense>
    </AppShell>
  );
}

const longDate = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });

function Bar({ share, label }: { share: number; label: string }) {
  const percent = Math.round(Math.min(1, share) * 100);
  return (
    <div>
      <div className="flex justify-between text-sm">
        <span>{label}</span>
        <span className="tabular text-ink-muted">{percent}%</span>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-ink/10" role="progressbar" aria-label={label} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
        <div className={percent >= 90 ? 'h-full rounded-full bg-warning-solid' : 'h-full rounded-full bg-accent-solid'} style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

/**
 * Spec 053 (LP-64): what this month's AI has been used, in photos and a percentage, never tokens
 * or model names. Reached from Menu only; warnings come as notifications when someone is on pace
 * to run out, never as banners on everyday screens.
 */
function Usage() {
  const today = todayLocal();
  const returned = useSearchParams().get('checkout') === 'done';
  const usage = useApi<AiUsageMe>(`/ai/usage?today=${today}`, { refreshInterval: returned ? 3000 : 0 });
  if (usage.error) return <ErrorNote message="Your AI use could not be loaded." />;
  if (!usage.data) return <Spinner />;
  const data = usage.data;
  // Back from the checkout: the welcome, which waits for the provider's word and then leads home.
  if (returned) return <PlusWelcome usage={data} />;
  return (
    <div className="mx-auto max-w-xl space-y-5">
      <PageHeader title="AI this month" />
      <section className="card space-y-4 p-5">
        <p className="text-sm text-ink-muted">
          {AI_TIER_LABELS[data.tier]}
          {data.plan.until ? ` until ${longDate(data.plan.until)}` : ''} · resets on {longDate(data.resetsOn)}
        </p>
        <div>
          <div className="flex justify-between text-sm">
            <span>Meal photos</span>
            <span className="tabular text-ink-muted">
              {data.photos.used} of {data.photos.limit}
            </span>
          </div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-ink/10" role="progressbar" aria-label="Meal photos" aria-valuenow={data.photos.used} aria-valuemin={0} aria-valuemax={data.photos.limit}>
            <div
              className={data.photos.used >= data.photos.limit * 0.9 ? 'h-full rounded-full bg-warning-solid' : 'h-full rounded-full bg-accent-solid'}
              style={{ width: `${Math.min(100, (data.photos.used / Math.max(1, data.photos.limit)) * 100)}%` }}
            />
          </div>
          <p className="mt-1 text-xs text-ink-faint">Answering the AI’s questions never counts.</p>
        </div>
        {data.chat && <Bar share={data.chat.usedShare} label="AI chat" />}
        {data.onStandard && (
          <p className="rounded-xl bg-warning-solid/10 px-3 py-2 text-sm text-warning">
            This month’s AI is used up, so photos are read by the standard reader until {longDate(data.resetsOn)}.
          </p>
        )}
      </section>
      {data.plan.trialAvailable && <TrialCard plan={data.plan} onStarted={() => void revalidate('/ai/')} />}
      <PlusPurchase plan={data.plan} />
    </div>
  );
}
