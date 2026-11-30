'use client';

import { Sparkles } from 'lucide-react';
import type { MyPlan } from '@life-portal/shared-types';
import { api } from '../lib/api';
import { useAction } from '../lib/hooks';
import { todayLocal } from '../lib/local-day';
import { ErrorNote } from './ui';

/** The opt-in free week: never pushed, never asks for a card (owner, 2026-11-30). */
export function TrialCard({ plan, onStarted, onDismiss }: { plan: MyPlan; onStarted: () => void; onDismiss?: () => void }) {
  const action = useAction();
  return (
    <section className="card space-y-2 p-5" aria-label="Free week of Plus">
      <p className="flex items-center gap-2 font-semibold">
        <Sparkles size={18} className="text-accent" aria-hidden /> A free week of Plus is waiting
      </p>
      <p className="text-sm text-ink-muted">
        {plan.trialDays} days of meal photos with every meal and the AI chat. No card, nothing renews: afterwards you are simply back on Free.
      </p>
      {action.error && <ErrorNote message={action.error} />}
      <div className="flex gap-2">
        <button
          type="button"
          className="btn-primary"
          disabled={action.pending}
          onClick={() =>
            void action.run(async () => {
              await api.post(`/ai/plan/trial?today=${todayLocal()}`);
              onStarted();
            })
          }
        >
          Start my free week
        </button>
        {onDismiss && (
          <button type="button" className="btn-ghost" onClick={onDismiss}>
            Not now
          </button>
        )}
      </div>
    </section>
  );
}
