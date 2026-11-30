'use client';

import clsx from 'clsx';
import { Sparkles } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { Food, FoodWithUsage, MealGuess, MealGuessItem, MealSlot } from '@life-portal/shared-types';
import { MEAL_SLOTS } from '@life-portal/shared-types';
import { mgToG } from '@life-portal/shared-domain';
import { api } from '../lib/api';
import { revalidate, useAction } from '../lib/hooks';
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
const ENTRY_NOTE = 'Estimated by AI from a photo';

/**
 * Spec 052: what the AI saw, checked before anything is logged. Each item shows what it was
 * matched to (your food, the world database, or the AI's own estimate, labelled), with an amount
 * the person can correct and a tick to leave it out. One button logs the ticked ones.
 */
export function MealGuessReview({
  guess,
  photoUrl,
  day,
  slot: initialSlot,
  onClose,
  onLogged,
}: {
  guess: MealGuess;
  photoUrl?: string;
  day: string;
  slot: MealSlot;
  onClose: () => void;
  onLogged: (count: number) => void;
}) {
  const [slot, setSlot] = useState<MealSlot>(initialSlot);
  const [rows, setRows] = useState(() => guess.items.map((item) => ({ item, keep: true, amount: String(item.amount) })));
  useEffect(() => setRows(guess.items.map((item) => ({ item, keep: true, amount: String(item.amount) }))), [guess]);
  const action = useAction();

  const total = useMemo(
    () =>
      rows.reduce((sum, row) => {
        const amount = Number(row.amount);
        return row.keep && Number.isFinite(amount) ? sum + Math.round((factsOf(row.item).energyKcal * amount) / 100) : sum;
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
      notes: `${ENTRY_NOTE}: these numbers are the AI's estimate, not from a label.`,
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
            const foodId = await foodFor(row.item);
            await api.post('/nutrition/entries', { day, slot, foodId, amount: Math.round(Number(row.amount)), note: ENTRY_NOTE });
          }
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
      {rows.length === 0 ? (
        <p className="text-sm text-ink-muted">No food found in this photo. Try another angle, or search.</p>
      ) : (
        <ul className="space-y-2" aria-label="Foods found">
          {rows.map((row, index) => {
            const facts = factsOf(row.item);
            const amount = Number(row.amount) || 0;
            const label =
              row.item.match.kind === 'own'
                ? 'Your food'
                : row.item.match.kind === 'world'
                  ? row.item.match.result.name
                  : 'AI estimate';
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
                  <span className={clsx('block truncate text-xs', row.item.match.kind === 'estimate' ? 'text-warning' : 'text-ink-faint')}>
                    {label}
                    {row.item.confidence < (guess.unsureBelow ?? 0.5) ? ' · not sure' : ''}
                  </span>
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
