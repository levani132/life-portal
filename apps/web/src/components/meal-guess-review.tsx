'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { MessageCircle, Sparkles } from 'lucide-react';
import { AI_CHAT_PATH } from './ai-chat';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Food, FoodWithUsage, MealGuess, MealGuessItem, MealGuessQuestion, MealSlot } from '@life-portal/shared-types';
import { MEAL_SLOTS } from '@life-portal/shared-types';
import { mgToG } from '@life-portal/shared-domain';
import { api } from '../lib/api';
import { revalidate, useAction } from '../lib/hooks';
import { mealPhotoBase64 } from '../lib/media';
import { FoodThumb } from './food-thumb';
import { Input, Modal, Select } from './ui';

/** What a matched item contributes per 100 of its unit. */
function factsOf(item: MealGuessItem) {
  if (item.match.kind === 'own') {
    const food = item.match.food;
    return { energyKcal: food.energyKcalPer100, proteinMg: food.proteinMgPer100, carbMg: food.carbMgPer100, fatMg: food.fatMgPer100 };
  }
  if (item.match.kind === 'world') {
    const result = item.match.result;
    return { energyKcal: result.energyKcalPer100 ?? 0, proteinMg: result.proteinMgPer100 ?? 0, carbMg: result.carbMgPer100 ?? 0, fatMg: result.fatMgPer100 ?? 0 };
  }
  return item.per100;
}

const SLOT_LABEL: Record<MealSlot, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack', uncategorized: 'Other' };
/** On every meal logged from a photo; LP-60's "Add what's left" finds them by it. */
export const MEAL_PHOTO_NOTE = 'Estimated by AI from a photo';
const ENTRY_NOTE = MEAL_PHOTO_NOTE;

/**
 * Spec 052: what the AI saw, checked before anything is logged. Each item shows what it was
 * matched to (your food, the world database, or the AI's own estimate, labelled), with an amount
 * the person can correct and a tick to leave it out. One button logs the ticked ones.
 */
export function MealGuessReview({
  guess,
  photo,
  onGuess,
  photoUrl,
  day,
  slot: initialSlot,
  onClose,
  onLogged,
}: {
  guess: MealGuess;
  /** The photo as sent (base64), for a follow-up after answering questions. */
  photo?: string;
  /** A follow-up answered: the corrected guess replaces this one. */
  onGuess?: (guess: MealGuess) => void;
  photoUrl?: string;
  day: string;
  slot: MealSlot;
  onClose: () => void;
  onLogged: (count: number) => void;
}) {
  const [slot, setSlot] = useState<MealSlot>(initialSlot);
  // LP-77: `estimate` swaps a matched food for the AI's own numbers (and back), one tap per item.
  const [rows, setRows] = useState(() => guess.items.map((item) => ({ item, keep: true, amount: String(item.amount), estimate: false })));
  useEffect(() => setRows(guess.items.map((item) => ({ item, keep: true, amount: String(item.amount), estimate: false }))), [guess]);
  const shown = (row: { item: MealGuessItem; estimate: boolean }): MealGuessItem => (row.estimate ? { ...row.item, match: { kind: 'estimate' } } : row.item);
  const action = useAction();

  const total = useMemo(
    () =>
      rows.reduce((sum, row) => {
        const amount = Number(row.amount);
        return row.keep && Number.isFinite(amount) ? sum + Math.round((factsOf(shown(row)).energyKcal * amount) / 100) : sum;
      }, 0),
    [rows],
  );
  const kept = rows.filter((row) => row.keep && Number(row.amount) > 0);

  /** The food an item is logged as: yours, one added from the world database, or a new one from the estimate. */
  async function foodFor(item: MealGuessItem): Promise<string> {
    if (item.match.kind === 'own') return item.match.food.id;
    if (item.match.kind === 'world' && item.match.result.worldId) {
      return (await api.post<FoodWithUsage>(`/nutrition/foods/world/${item.match.result.worldId}`)).id;
    }
    const made = await api.post<Food>('/nutrition/foods', {
      name: item.name.slice(0, 100),
      unit: item.unit,
      servingSize: Math.max(1, Math.round(item.amount)),
      entryMode: 'per_100',
      energyKcal: item.per100.energyKcal,
      proteinMg: item.per100.proteinMg,
      carbMg: item.per100.carbMg,
      fatMg: item.per100.fatMg,
      notes: `${ENTRY_NOTE}: these numbers are the AI's estimate, not from a label.${item.why ? ` ${item.why}` : ''}`.slice(0, 500),
    });
    return made.id;
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Your meal, as the AI saw it"
      submitLabel={kept.length > 1 ? `Log ${kept.length} foods` : 'Log it'}
      pending={action.pending}
      error={action.error}
      onSubmit={() =>
        void action.run(async () => {
          for (const row of kept) {
            const foodId = await foodFor(shown(row));
            await api.post('/nutrition/entries', { day, slot, foodId, amount: Math.round(Number(row.amount)), note: ENTRY_NOTE });
          }
          // Spec 053 (LP-65): how much was corrected, by model only; never the foods. Not awaited.
          void api
            .post(`/ai/feedback?today=${day}`, {
              model: guess.model,
              itemsShown: rows.length,
              itemsRemoved: rows.filter((row) => !row.keep || !(Number(row.amount) > 0)).length,
              amountsChanged: kept.filter((row) => Math.round(Number(row.amount)) !== Math.round(row.item.amount)).length,
            })
            .catch(() => undefined);
          await revalidate('/nutrition');
          onLogged(kept.length);
        })
      }
    >
      <div className="flex items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL, never uploaded. */}
        {photoUrl && <img src={photoUrl} alt="" className="h-16 w-16 shrink-0 rounded-xl object-cover" />}
        <p className="flex-1 text-xs text-ink-muted">
          <Sparkles size={12} className="mr-1 inline text-accent" aria-hidden />
          {guess.basis}
        </p>
      </div>
      {guess.looksEaten && (
        <p className="rounded-xl bg-warning-solid/10 px-3 py-2 text-sm text-warning">
          This plate looks mostly eaten, so these amounts are what is left. Correct them to what you ate, or take the photo before eating next time.
        </p>
      )}
      {guess.note && <p className="text-sm text-warning">{guess.note}</p>}
      {/* LP-61: for what a list cannot say ("my grandmother's recipe"), the chat, with what the AI saw. The photo stays here. */}
      <Link
        href={`${AI_CHAT_PATH}?draft=${encodeURIComponent(`About my meal photo (the AI saw ${rows.filter((row) => row.keep).map((row) => `${row.item.name} ${row.amount} ${row.item.unit}`).join(', ') || 'nothing it could name'}): `)}`}
        className="inline-flex items-center gap-1 text-sm font-medium text-accent"
      >
        <MessageCircle size={14} aria-hidden /> Ask in chat instead
      </Link>
      {guess.questions?.length && !guess.followUp && photo && onGuess ? (
        <Questions
          questions={guess.questions}
          onSend={async (answers, extraPhoto) =>
            onGuess(
              await api.post<MealGuess>('/nutrition/meal-guess/answer', {
                photo,
                ...(extraPhoto ? { extraPhoto } : {}),
                consent: true,
                earlier: rows.map((row) => ({ name: row.item.name, amount: Number(row.amount) || row.item.amount, unit: row.item.unit })),
                answers,
              }),
            )
          }
        />
      ) : null}
      {guess.followUp && <p className="text-xs text-ink-muted">Updated with your answers.</p>}
      {rows.length === 0 ? (
        <p className="text-sm text-ink-muted">No food found in this photo. Try another angle, or search.</p>
      ) : (
        <ul className="space-y-2" aria-label="Foods found">
          {rows.map((row, index) => {
            const item = shown(row);
            const facts = factsOf(item);
            const amount = Number(row.amount) || 0;
            const label =
              item.match.kind === 'own'
                ? 'Your food'
                : item.match.kind === 'world'
                  ? item.match.result.name
                  : 'AI estimate';
            const matched = row.item.match.kind !== 'estimate';
            return (
              <li key={index} className={clsx('flex items-center gap-3 rounded-xl border border-border p-2', !row.keep && 'opacity-50')}>
                <input
                  type="checkbox"
                  className="h-5 w-5 shrink-0 accent-accent-solid"
                  checked={row.keep}
                  aria-label={`Log ${row.item.name}`}
                  onChange={(event) => setRows((list) => list.map((other, at) => (at === index ? { ...other, keep: event.target.checked } : other)))}
                />
                <FoodThumb name={row.item.name} macros={{ proteinMg: facts.proteinMg, carbMg: facts.carbMg, fatMg: facts.fatMg }} size={36} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-ink">{row.item.name}</span>
                  <span className={clsx('block truncate text-xs', item.match.kind === 'estimate' ? 'text-warning' : 'text-ink-faint')}>
                    {label}
                    {row.item.confidence < (guess.unsureBelow ?? 0.5) ? ' · not sure' : ''}
                  </span>
                  {item.match.kind === 'estimate' && row.item.why && <span className="block text-[11px] leading-snug text-ink-muted">{row.item.why}</span>}
                  {matched && (
                    <button
                      type="button"
                      className="text-[11px] font-medium text-accent"
                      onClick={() => setRows((list) => list.map((other, at) => (at === index ? { ...other, estimate: !other.estimate } : other)))}
                    >
                      {row.estimate ? `Use ${row.item.match.kind === 'own' ? 'your food' : 'the database'} instead` : 'Not this food? Use the AI estimate'}
                    </button>
                  )}
                  <span className="tabular block text-xs text-ink-faint">
                    {Math.round((facts.energyKcal * amount) / 100)} kcal · P {mgToG(Math.round((facts.proteinMg * amount) / 100))} g
                  </span>
                </span>
                <span className="flex w-[5.5rem] shrink-0 items-center gap-1">
                  <Input
                    inputMode="numeric"
                    value={row.amount}
                    aria-label={`Amount of ${row.item.name}`}
                    onChange={(event) => setRows((list) => list.map((other, at) => (at === index ? { ...other, amount: event.target.value } : other)))}
                  />
                  <span className="text-xs text-ink-faint">{row.item.unit}</span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex items-center justify-between gap-3">
        <Select value={slot} onChange={(event) => setSlot(event.target.value as MealSlot)} aria-label="Meal">
          {MEAL_SLOTS.map((option) => (
            <option key={option} value={option}>
              {SLOT_LABEL[option]}
            </option>
          ))}
        </Select>
        <p className="tabular shrink-0 text-sm font-semibold">≈ {total} kcal</p>
      </div>
    </Modal>
  );
}

/**
 * LP-59: the model's questions (at most 2). Tap a choice or type an answer, add a photo if it
 * asked for one, then Update: one free follow-up corrects the list. Skipping is always fine: the
 * list below is already the best guess.
 */
function Questions({
  questions,
  onSend,
}: {
  questions: MealGuessQuestion[];
  onSend: (answers: { question: string; answer: string }[], extraPhoto?: string) => Promise<void>;
}) {
  const [answers, setAnswers] = useState<string[]>(() => questions.map(() => ''));
  const [extra, setExtra] = useState<{ base64: string; url: string } | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const action = useAction();
  const answered = answers.map((answer, index) => ({ question: questions[index].text, answer: answer.trim() })).filter((pair) => pair.answer);
  return (
    <section className="space-y-3 rounded-xl border border-accent-solid/30 bg-accent-solid/5 p-3" aria-label="Questions from the AI">
      {questions.map((question, index) => (
        <div key={index} className="space-y-1.5">
          <p className="text-sm font-medium">{question.text}</p>
          {question.choices.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {question.choices.map((choice) => (
                <button
                  key={choice}
                  type="button"
                  aria-pressed={answers[index] === choice}
                  onClick={() => setAnswers((list) => list.map((value, at) => (at === index ? (value === choice ? '' : choice) : value)))}
                  className={clsx(
                    'rounded-full border px-3 py-1 text-xs font-medium',
                    answers[index] === choice ? 'border-accent-solid bg-accent-solid/15 text-accent' : 'border-border text-ink-muted',
                  )}
                >
                  {choice}
                </button>
              ))}
            </div>
          )}
          <Input
            value={question.choices.includes(answers[index]) ? '' : answers[index]}
            onChange={(event) => setAnswers((list) => list.map((value, at) => (at === index ? event.target.value : value)))}
            placeholder={question.choices.length ? 'Or type it' : 'Your answer'}
            aria-label={`Answer: ${question.text}`}
            maxLength={200}
          />
          {question.wantsPhoto && (
            <div className="flex items-center gap-2">
              <button type="button" className="btn-ghost text-xs" onClick={() => file.current?.click()}>
                {extra ? 'Another photo' : 'Add a photo'}
              </button>
              {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL. */}
              {extra && <img src={extra.url} alt="" className="h-10 w-10 rounded-lg object-cover" />}
            </div>
          )}
        </div>
      ))}
      <input
        ref={file}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(event) => {
          const picked = event.target.files?.[0];
          event.target.value = '';
          if (picked) void mealPhotoBase64(picked).then((base64) => setExtra({ base64, url: URL.createObjectURL(picked) }));
        }}
      />
      {action.error && <p className="text-xs text-danger">{action.error}</p>}
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="btn-primary text-sm"
          disabled={action.pending || (answered.length === 0 && !extra)}
          onClick={() => void action.run(() => onSend(answered, extra?.base64))}
        >
          {action.pending ? 'Updating…' : 'Update'}
        </button>
        <span className="text-xs text-ink-faint">Optional. Answers never count toward your photos.</span>
      </div>
    </section>
  );
}
