'use client';

import clsx from 'clsx';
import { useState } from 'react';
import { ClipboardList, Dumbbell, Flame, Plus, X } from 'lucide-react';
import type { ExerciseListItem, PlanList, SessionListItem, SessionPage, TrainingPostSelection } from '@life-portal/shared-types';
import { api } from '../lib/api';
import { useApi } from '../lib/hooks';
import { actingPageId } from '../lib/identity';
import { Option } from './post-food-picker';
import { ExerciseForm } from './training/exercise-form';
import { PlanEditor } from './training/plan-editor';
import { ErrorNote, Spinner } from './ui';

type Tab = 'workouts' | 'plans' | 'exercises';
const TABS: { id: Tab; label: string }[] = [
  { id: 'workouts', label: 'Workouts' },
  { id: 'plans', label: 'Plans' },
  { id: 'exercises', label: 'Exercises' },
];

const minutes = (seconds: number) => `${Math.max(1, Math.round(seconds / 60))} min`;

/**
 * LP-115: chooses something from Training to attach to a post, laid out like the Food picker: a
 * finished workout (today's push day included), one of your plans, or one of your own exercises.
 * Plans and exercises can be made here too, and come back attached. What is shared is built by the
 * server from the choice (spec 036): weights and records only when the author turns them on in
 * the post. A page has no workouts, so it sees plans and exercises.
 */
export function PostTrainingPicker({ onPick, onClose }: { onPick: (selection: TrainingPostSelection) => void; onClose: () => void }) {
  const asPage = !!actingPageId();
  const [tab, setTab] = useState<Tab>(asPage ? 'plans' : 'workouts');
  const [making, setMaking] = useState<'plan' | 'exercise' | null>(null);
  const sessions = useApi<SessionPage>(!asPage && tab === 'workouts' ? '/training/sessions' : null);
  const [older, setOlder] = useState<{ sessions: SessionListItem[]; nextCursor?: string } | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const plans = useApi<PlanList>(tab === 'plans' ? '/training/plans' : null);
  const exercises = useApi<ExerciseListItem[]>(tab === 'exercises' ? '/training/exercises?own=1&limit=100' : null);

  const pick = (selection: TrainingPostSelection) => {
    onPick(selection);
    onClose();
  };
  const finished = [...(sessions.data?.sessions ?? []), ...(older?.sessions ?? [])].filter((session) => session.status === 'finished');
  const nextCursor = older ? older.nextCursor : sessions.data?.nextCursor;
  const loadOlder = () => {
    if (!nextCursor) return;
    setLoadingOlder(true);
    api
      .get<SessionPage>(`/training/sessions?cursor=${encodeURIComponent(nextCursor)}`)
      .then((page) => setOlder((now) => ({ sessions: [...(now?.sessions ?? []), ...page.sessions], nextCursor: page.nextCursor })))
      .finally(() => setLoadingOlder(false));
  };
  const dayLabel = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

  if (making === 'plan') {
    return (
      <div className="fixed inset-0 z-[60] flex flex-col bg-surface" role="dialog" aria-modal="true" aria-label="New training plan" data-no-tab-swipe>
        <header className="flex items-center gap-2 border-b border-border px-2 pb-2 pt-[calc(env(safe-area-inset-top)+0.5rem)]">
          <button type="button" aria-label="Back" className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-ink/5" onClick={() => setMaking(null)}>
            <X size={22} />
          </button>
          <h2 className="flex-1 text-center text-base font-semibold">New training plan</h2>
          <span className="h-10 w-10" />
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)] pt-3">
          <PlanEditor onDone={(id) => (id ? pick({ kind: 'plan', planId: id }) : setMaking(null))} />
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-surface" role="dialog" aria-modal="true" aria-label="Add from Training" data-no-tab-swipe>
      <header className="flex items-center gap-2 border-b border-border px-2 pb-2 pt-[calc(env(safe-area-inset-top)+0.5rem)]">
        <button type="button" aria-label="Back to post" className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-ink/5" onClick={onClose}>
          <X size={22} />
        </button>
        <h2 className="flex-1 text-center text-base font-semibold">Add from Training</h2>
        {tab === 'plans' || tab === 'exercises' ? (
          <button
            type="button"
            aria-label={tab === 'plans' ? 'New plan' : 'New exercise'}
            className="flex h-10 shrink-0 items-center gap-1 rounded-full px-3 text-sm font-medium text-accent hover:bg-ink/5"
            onClick={() => setMaking(tab === 'plans' ? 'plan' : 'exercise')}
          >
            <Plus size={18} aria-hidden /> New
          </button>
        ) : (
          <span className="h-10 w-10" />
        )}
      </header>
      <div className="no-scrollbar flex gap-1 overflow-x-auto border-b border-border px-3 py-2">
        {TABS.filter((item) => !asPage || item.id !== 'workouts').map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={tab === item.id}
            onClick={() => setTab(item.id)}
            className={clsx('shrink-0 rounded-full px-3.5 py-1.5 text-sm', tab === item.id ? 'bg-ink text-surface' : 'text-ink-muted hover:bg-ink/5')}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)] pt-3">
        {tab === 'workouts' ? (
          sessions.error ? (
            <ErrorNote message={(sessions.error as Error).message} />
          ) : !sessions.data ? (
            <Spinner label="Opening your workouts…" />
          ) : finished.length === 0 ? (
            <p className="py-10 text-center text-sm text-ink-muted">No finished workouts yet. Finish one in Training and it shows here.</p>
          ) : (
            <>
              <ul className="space-y-1">
                {finished.map((session) => (
                  <Option
                    key={session.id}
                    icon={Flame}
                    title={session.plan?.workoutName ?? (session.exerciseNames.slice(0, 2).join(', ') || 'Workout')}
                    detail={`${dayLabel(session.day)} · ${minutes(session.durationSeconds)} · ${session.setCount} ${session.setCount === 1 ? 'set' : 'sets'}`}
                    onClick={() => pick({ kind: 'workout', sessionId: session.id })}
                  />
                ))}
              </ul>
              {nextCursor && (
                <div className="flex justify-center py-3">
                  <button type="button" className="btn-ghost text-sm" disabled={loadingOlder} onClick={loadOlder}>
                    {loadingOlder ? 'Loading…' : 'Older workouts'}
                  </button>
                </div>
              )}
              <p className="mt-3 px-1 text-xs text-ink-muted">Weights, reps and records stay hidden unless you turn them on in the post.</p>
            </>
          )
        ) : tab === 'plans' ? (
          plans.error ? (
            <ErrorNote message={(plans.error as Error).message} />
          ) : !plans.data ? (
            <Spinner label="Opening your plans…" />
          ) : plans.data.own.length === 0 ? (
            <p className="py-10 text-center text-sm text-ink-muted">No plans of your own yet. Tap New to make one.</p>
          ) : (
            <ul className="space-y-1">
              {plans.data.own.map((plan) => (
                <Option
                  key={plan.id}
                  icon={ClipboardList}
                  title={plan.name}
                  detail={`${plan.workoutCount} ${plan.workoutCount === 1 ? 'workout' : 'workouts'} · ${plan.exerciseCount} exercises`}
                  onClick={() => pick({ kind: 'plan', planId: plan.id })}
                />
              ))}
            </ul>
          )
        ) : exercises.error ? (
          <ErrorNote message={(exercises.error as Error).message} />
        ) : !exercises.data ? (
          <Spinner label="Opening your exercises…" />
        ) : exercises.data.length === 0 ? (
          <p className="py-10 text-center text-sm text-ink-muted">No exercises of your own yet. Tap New to make one. (Exercises from the shared list cannot be posted on their own.)</p>
        ) : (
          <ul className="space-y-1">
            {exercises.data.map((exercise) => (
              <Option key={exercise.id} icon={Dumbbell} title={exercise.name} detail={exercise.primaryMuscles.join(', ')} onClick={() => pick({ kind: 'exercise', exerciseId: exercise.id })} />
            ))}
          </ul>
        )}
      </div>
      <ExerciseForm open={making === 'exercise'} onClose={() => setMaking(null)} onSaved={(exercise) => pick({ kind: 'exercise', exerciseId: exercise.id })} />
    </div>
  );
}
