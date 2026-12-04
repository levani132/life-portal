'use client';
import clsx from 'clsx';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { Check, Scale } from 'lucide-react';
import type { AiChatMessage, AiExerciseCard, AiProgrammeCard, AiRecipeCard, AiTargetsCard, AiWeighInCard, PlanRuleInput } from '@life-portal/shared-types';
import { describePlanRule, mgToG } from '@life-portal/shared-domain';
import { api, NetworkError } from '../lib/api';
import { revalidate } from '../lib/hooks';
import { todayLocal } from '../lib/local-day';

/**
 * LP-122, LP-200: the coach's other cards: a programme, a recipe, a weigh-in, new targets and an
 * exercise of their own. Each saves only on the person's tap, like every card.
 */
export type MoreCard = AiProgrammeCard | AiRecipeCard | AiWeighInCard | AiTargetsCard | AiExerciseCard;

const SLOT_LABEL: Record<string, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack', uncategorized: 'Other' };
const kg = (grams: number) => `${(Math.round(grams / 100) / 10).toLocaleString('en-GB')} kg`;
const words = (value: string) => value.replace(/_/g, ' ');
const dayText = (day: string) =>
  day === todayLocal() ? 'today' : new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
function errorText(caught: unknown, fallback: string) {
  if (caught instanceof NetworkError) return 'This needs a connection.';
  return caught instanceof Error ? caught.message : fallback;
}

/** "60 kg × 8", "3 × 8–12", "45 s": one exercise's sets as the plan editor would show them. */
export function targetsText(targets: { reps?: number; repsMax?: number; durationSeconds?: number; weightGrams?: number }[]): string {
  const first = targets[0];
  if (!first) return '';
  const what = first.durationSeconds != null ? `${first.durationSeconds} s` : `${first.reps ?? ''}${first.repsMax ? `–${first.repsMax}` : ''}`;
  const weight = first.weightGrams ? ` @ ${Math.round(first.weightGrams / 100) / 10} kg` : '';
  return `${targets.length} × ${what}${weight}`;
}

/** Rules on a meal plan, one sentence each, as the plan editor words them. */
export function PlanRuleList({ rules }: { rules: PlanRuleInput[] }) {
  return (
    <ul className="mt-0.5 space-y-0.5 text-xs text-ink-muted">
      {rules.map((rule, index) => (
        <li key={index} className="flex gap-1.5">
          <Scale size={12} className="mt-0.5 shrink-0 text-accent" aria-hidden />
          <span className="min-w-0">{describePlanRule(rule)}</span>
        </li>
      ))}
    </ul>
  );
}

const LABEL: Record<MoreCard['kind'], string> = { programme: 'Programme', recipe: 'Recipe', weighIn: 'Weigh-in', targets: 'Your targets', exercise: 'New exercise' };
const SAVE: Record<MoreCard['kind'], [string, string]> = {
  programme: ['Save only', 'Saved to your programmes'],
  recipe: ['Save recipe', 'Saved to your recipes'],
  weighIn: ['Save weight', 'Weight saved'],
  targets: ['Use these targets', 'Your targets are changed'],
  exercise: ['Add exercise', 'Added to your exercises'],
};
/** What a saved card touched, refreshed after Save. */
const TOUCHES: Record<MoreCard['kind'], string[]> = {
  programme: ['/programmes', '/training/plans', '/nutrition/meal-plans'],
  recipe: ['/nutrition/meals', '/nutrition'],
  weighIn: ['/nutrition/weigh-ins', '/nutrition'],
  targets: ['/nutrition/profile', '/nutrition'],
  exercise: ['/training/exercises'],
};

export function CoachMoreCard({ message, card, onChange }: { message: AiChatMessage; card: MoreCard; onChange: (next: AiChatMessage) => void }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [started, setStarted] = useState(false);
  const post = (what: 'log' | 'dismiss') =>
    api.post<AiChatMessage>(`/ai/chat/messages/${message.id}/cards/${card.id}/${what}`).then((next) => {
      onChange(next);
      if (what === 'log') for (const key of TOUCHES[card.kind]) void revalidate(key);
      return next;
    });
  const act = (what: 'log' | 'dismiss') => {
    setPending(true);
    setError(null);
    post(what)
      .catch((caught: unknown) => setError(errorText(caught, 'That could not be saved.')))
      .finally(() => setPending(false));
  };
  /** A programme: save, then follow its meal plan from today, like "Start this programme". */
  const start = () => {
    setPending(true);
    setError(null);
    void (async () => {
      try {
        const next = card.status === 'logged' ? message : await post('log');
        const saved = next.cards?.find((each) => each.id === card.id) as AiProgrammeCard | undefined;
        const mealPlanId = saved?.mealPlanId ?? saved?.mealPlanRef?.id;
        if (mealPlanId) {
          await api.put(`/nutrition/meal-plans/${mealPlanId}/follow`, { today: todayLocal() });
          await Promise.all([revalidate('/nutrition/meal-plans'), revalidate('/nutrition')]);
        }
        setStarted(true);
      } catch (caught) {
        setError(errorText(caught, 'That programme could not be started.'));
      } finally {
        setPending(false);
      }
    })();
  };
  const programmeFollowable = card.kind === 'programme' && Boolean(card.mealPlan || card.mealPlanRef);
  return (
    <div className={clsx('mt-2 w-full max-w-sm rounded-2xl border border-border bg-surface p-3 text-sm text-ink', card.status === 'dismissed' && 'opacity-60')}>
      <p className="text-xs font-semibold uppercase tracking-wide text-ink-faint">{LABEL[card.kind]}</p>
      <Body card={card} />
      {error && <p className="mt-2 text-xs text-danger">{error}</p>}
      {card.status === 'proposed' ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {programmeFollowable && (
            <button type="button" className="btn-primary" disabled={pending} onClick={start}>
              {pending ? 'Saving…' : 'Save and start'}
            </button>
          )}
          <button type="button" className={programmeFollowable ? 'btn-ghost' : 'btn-primary'} disabled={pending} onClick={() => act('log')}>
            {pending && !programmeFollowable ? 'Saving…' : SAVE[card.kind][0]}
          </button>
          <button type="button" className="btn-ghost" disabled={pending} onClick={() => act('dismiss')}>
            Not now
          </button>
        </div>
      ) : card.status === 'logged' ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <p className="flex items-center gap-1 text-xs font-medium text-ink-muted">
            <Check size={14} className="text-success" aria-hidden />
            {started ? 'Saved, and its meal plan followed from today' : SAVE[card.kind][1]}
          </p>
          {programmeFollowable && !started && (
            <button type="button" className="btn-ghost" disabled={pending} onClick={start}>
              Start it
            </button>
          )}
          {(card.kind === 'programme' || card.kind === 'recipe' || card.kind === 'targets' || card.kind === 'weighIn') && (
            <Link href="/nutrition" className="btn-ghost">
              Open Food
            </Link>
          )}
        </div>
      ) : (
        <p className="mt-2 text-xs font-medium text-ink-muted">Not saved</p>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mt-2 border-t border-border pt-1.5">
      <p className="text-xs font-semibold">{title}</p>
      {children}
    </div>
  );
}

function Row({ left, right }: { left: ReactNode; right?: ReactNode }) {
  return (
    <li className="flex justify-between gap-3 text-xs">
      <span className="min-w-0 truncate">{left}</span>
      {right !== undefined && <span className="tabular shrink-0 text-ink-muted">{right}</span>}
    </li>
  );
}

function Body({ card }: { card: MoreCard }) {
  switch (card.kind) {
    case 'programme':
      return (
        <>
          <p className="mt-1 font-semibold">{card.name}</p>
          {card.description && <p className="mt-0.5 text-xs text-ink-muted">{card.description}</p>}
          {card.trainingPlan ? (
            <Section title={`Training: ${card.trainingPlan.name}`}>
              <ul className="mt-0.5 space-y-0.5">
                {card.trainingPlan.workouts.map((workout, index) => (
                  <Row key={index} left={workout.name} right={`${workout.exercises.length} exercises`} />
                ))}
              </ul>
            </Section>
          ) : card.trainingPlanRef ? (
            <Section title="Training">
              <p className="text-xs text-ink-muted">Your plan “{card.trainingPlanRef.name}”</p>
            </Section>
          ) : null}
          {card.mealPlan ? (
            <Section title={`Meals: ${card.mealPlan.name}`}>
              {card.mealPlan.rules?.length ? <PlanRuleList rules={card.mealPlan.rules} /> : null}
              <ul className="mt-0.5 space-y-0.5">
                {card.mealPlan.days.map((day, index) => (
                  <Row
                    key={index}
                    left={day.name}
                    right={`${day.entries.reduce((sum, entry) => sum + entry.energyKcal, 0)} kcal · P ${mgToG(day.entries.reduce((sum, entry) => sum + entry.proteinMg, 0), 0)} g`}
                  />
                ))}
              </ul>
            </Section>
          ) : card.mealPlanRef ? (
            <Section title="Meals">
              <p className="text-xs text-ink-muted">Your plan “{card.mealPlanRef.name}”</p>
            </Section>
          ) : null}
        </>
      );
    case 'recipe': {
      const kcal = card.items.reduce((sum, item) => sum + item.energyKcal, 0);
      const protein = card.items.reduce((sum, item) => sum + item.proteinMg, 0);
      return (
        <>
          <p className="mt-1 font-semibold">{card.name}</p>
          <p className="tabular mt-0.5 text-xs text-ink-muted">
            {card.servings ? `${card.servings} servings · ${Math.round(kcal / card.servings)} kcal · P ${mgToG(protein / card.servings, 0)} g each` : `${kcal} kcal · P ${mgToG(protein, 0)} g`}
            {card.slot && ` · ${SLOT_LABEL[card.slot] ?? card.slot}`}
          </p>
          {card.items.length > 0 && (
            <ul className="mt-1.5 space-y-0.5 border-t border-border pt-1.5">
              {card.items.map((item, index) => (
                <Row key={index} left={item.name} right={`${item.amount} ${item.unit}`} />
              ))}
            </ul>
          )}
          {card.ingredients?.length ? (
            <Section title="Also">
              <ul className="list-disc pl-4 text-xs text-ink-muted">
                {card.ingredients.map((line, index) => (
                  <li key={index}>{line}</li>
                ))}
              </ul>
            </Section>
          ) : null}
          {card.steps?.length ? (
            <Section title="Method">
              <ol className="list-decimal space-y-0.5 pl-4 text-xs text-ink-muted">
                {card.steps.map((line, index) => (
                  <li key={index}>{line}</li>
                ))}
              </ol>
            </Section>
          ) : null}
        </>
      );
    }
    case 'weighIn':
      return (
        <>
          <p className="tabular mt-1 text-lg font-semibold">{kg(card.weightGrams)}</p>
          <p className="text-xs text-ink-muted">
            {dayText(card.day)}
            {card.replacesGrams !== undefined && ` · replaces ${kg(card.replacesGrams)}`}
          </p>
        </>
      );
    case 'targets': {
      const rows: [string, number | undefined, number | undefined, string][] = [
        ['Calories', card.now.energyKcal, card.energyKcal, ' kcal'],
        ['Protein', card.now.proteinG, card.proteinG, ' g'],
        ['Fat', card.now.fatG, card.fatG, ' g'],
        ['Carbs', card.now.carbG, card.carbG, ' g'],
      ];
      return (
        <ul className="mt-1.5 space-y-1">
          {rows
            .filter(([, , next]) => next !== undefined)
            .map(([label, now, next, unit]) => (
              <Row key={label} left={label} right={<>{now !== undefined && <span className="text-ink-faint line-through">{now.toLocaleString('en-GB')}</span>} <span className="font-semibold text-ink">{next!.toLocaleString('en-GB')}{unit}</span></>} />
            ))}
          {card.targetWeightGrams !== undefined && (
            <Row
              left="Target weight"
              right={<>{card.now.targetWeightGrams !== undefined && <span className="text-ink-faint line-through">{kg(card.now.targetWeightGrams)}</span>} <span className="font-semibold text-ink">{kg(card.targetWeightGrams)}</span></>}
            />
          )}
          <li className="pt-0.5 text-[11px] text-ink-faint">Your own figures replace what the app works out; you can go back in Food → You.</li>
        </ul>
      );
    }
    case 'exercise':
      return (
        <>
          <p className="mt-1 font-semibold">{card.exercise.name}</p>
          <p className="mt-0.5 text-xs text-ink-muted">
            {card.exercise.primaryMuscles.map(words).join(', ')}
            {card.exercise.secondaryMuscles?.length ? <span className="text-ink-faint"> · also {card.exercise.secondaryMuscles.map(words).join(', ')}</span> : null}
          </p>
          <p className="text-xs text-ink-muted">
            {words(card.exercise.equipmentType)} · {words(card.exercise.measure).replace('reps', '× reps')}
          </p>
          {card.exercise.instructions?.length ? (
            <ul className="mt-1.5 list-disc border-t border-border pl-4 pt-1.5 text-xs text-ink-muted">
              {card.exercise.instructions.map((line, index) => (
                <li key={index}>{line}</li>
              ))}
            </ul>
          ) : null}
        </>
      );
  }
}
