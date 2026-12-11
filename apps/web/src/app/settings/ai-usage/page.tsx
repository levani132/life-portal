'use client';

import { AI_TIER_LABELS, type AiUsageMe } from '@life-portal/shared-types';
import { AppShell } from '../../../components/app-shell';
import { PageHeader } from '../../../components/page-header';
import { CreditsCard } from '../../../components/coach-credits';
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

/** The month's photos: a bar against the allowance, or (no limit, LP-336) no bar at all. */
function PhotoAllowance({ photos }: { photos: AiUsageMe['photos'] }) {
  const limit = photos.limit;
  if (limit === null) {
    return (
      <div>
        <div className="flex justify-between text-sm">
          <span>Meal photos</span>
          <span className="tabular text-ink-muted">{photos.used} this month</span>
        </div>
        <p className="mt-1 text-xs text-ink-faint">No monthly or daily limit.</p>
      </div>
    );
  }
  return (
    <div>
      <div className="flex justify-between text-sm">
        <span>Meal photos</span>
        <span className="tabular text-ink-muted">
          {photos.used} of {limit}
        </span>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-ink/10" role="progressbar" aria-label="Meal photos" aria-valuenow={photos.used} aria-valuemin={0} aria-valuemax={limit}>
        <div
          className={photos.used >= limit * 0.9 ? 'h-full rounded-full bg-warning-solid' : 'h-full rounded-full bg-accent-solid'}
          style={{ width: `${Math.min(100, (photos.used / Math.max(1, limit)) * 100)}%` }}
        />
      </div>
      <p className="mt-1 text-xs text-ink-faint">Answering the AI’s questions never counts.</p>
    </div>
  );
}

const longDate = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
/** LP-305: a plan ending in another year says which, or "until December 31" reads as this year. */
const untilDate = (day: string, today: string) =>
  day.slice(0, 4) === today.slice(0, 4)
    ? longDate(day)
    : new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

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
          {/* LP-279: Plus given to an approved LifePortal creator. */}
          {data.tier === 'plus' && data.plan.source === 'creator' ? ' (creator)' : ''}
          {data.plan.until ? ` until ${untilDate(data.plan.until, today)}` : ''} · resets on {longDate(data.resetsOn)}
        </p>
        <PhotoAllowance photos={data.photos} />
        {data.onStandard && (
          <p className="rounded-xl bg-warning-solid/10 px-3 py-2 text-sm text-warning">
            {data.photos.limit === null
              ? `Photos are read by the standard reader until ${longDate(data.resetsOn)}.`
              : `This month’s photo allowance is used up, so photos are read by the standard reader until ${longDate(data.resetsOn)}.`}
          </p>
        )}
      </section>
      {data.credits && <CreditsCard credits={data.credits} />}
      {data.plan.trialAvailable && <TrialCard plan={data.plan} onStarted={() => void revalidate('/ai/')} />}
      <PlusPurchase plan={data.plan} />
    </div>
  );
}
