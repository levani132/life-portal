'use client';

import clsx from 'clsx';
import { useRef, useState } from 'react';
import type { MealGuessAdmin, MealGuessComparisonRow, MealGuessModel, PortalState } from '@life-portal/shared-types';
import { AppShell } from '../../../components/app-shell';
import { PageHeader } from '../../../components/page-header';
import { ErrorNote, Field, Select, Spinner } from '../../../components/ui';
import { api } from '../../../lib/api';
import { useAction, useApi } from '../../../lib/hooks';
import { mealPhotoBase64 } from '../../../lib/media';

export default function MealGuessSettingsPage() {
  return (
    <AppShell>
      <MealGuessSettings />
    </AppShell>
  );
}

/** Millionths of a dollar as cents, to two places: the per-photo costs are fractions of a cent. */
const cents = (micros: number) => `${(micros / 10_000).toFixed(micros < 10_000 ? 3 : 2)}¢`;
const dollars = (micros: number) => `$${(micros / 1_000_000).toFixed(2)}`;
const PROVIDER = { anthropic: 'Anthropic', openai: 'OpenAI' } as const;

/**
 * Spec 052: the developer's side of the meal guess. Which model people use (or off), the same
 * photo through several models side by side with what each call cost, and the last 30 days.
 */
function MealGuessSettings() {
  const portal = useApi<PortalState>('/portal');
  const developer = portal.data?.cohort === 'developer';
  const admin = useApi<MealGuessAdmin>(developer ? '/nutrition/meal-guess/admin' : null);
  const action = useAction();
  if (!portal.data) return <Spinner />;
  if (!developer) return <ErrorNote message="The meal guess settings are for the developer." />;
  if (!admin.data) return <Spinner />;
  const data = admin.data;
  const usable = (model: MealGuessModel) => data.keys[model.provider];

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader title="Meal guess (AI)" />
      <section className="card space-y-3 p-5">
        <h2 className="font-semibold">The model people use</h2>
        <Field label="Model" hint="Off hides the meal guess: the camera's shutter then leads to search.">
          <Select
            value={data.model ?? ''}
            disabled={action.pending}
            onChange={(event) =>
              void action.run(async () => {
                await admin.mutate(await api.put<MealGuessAdmin>('/nutrition/meal-guess/admin/model', { model: event.target.value || undefined }), false);
              })
            }
          >
            <option value="">Off</option>
            {data.models.map((model) => (
              <option key={model.id} value={model.id} disabled={!usable(model)}>
                {model.label} · ${model.inputPerMillion} / ${model.outputPerMillion}
                {usable(model) ? '' : ' (no key)'}
              </option>
            ))}
          </Select>
        </Field>
        <p className="text-xs text-ink-muted">
          Keys on Render: Anthropic {data.keys.anthropic ? 'set' : 'missing (ANTHROPIC_API_KEY, or the ANTHROPIC_FEDERATION_RULE_ID sign-in)'} · OpenAI {data.keys.openai ? 'set' : 'missing (OPENAI_API_KEY)'}. Prices per million tokens (in / out), read from the providers’ pages on {data.pricesCheckedOn}.
        </p>
        {action.error && <ErrorNote message={action.error} />}
      </section>

      <Compare models={data.models} usable={usable} />

      <section className="card space-y-2 p-5">
        <h2 className="font-semibold">Last 30 days</h2>
        {data.usage.length === 0 ? (
          <p className="text-sm text-ink-muted">No photos read yet.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-ink-faint">
              <tr>
                <th className="py-1 font-medium">Model</th>
                <th className="py-1 text-right font-medium">Photos</th>
                <th className="py-1 text-right font-medium">Per photo</th>
                <th className="py-1 text-right font-medium">Total</th>
              </tr>
            </thead>
            <tbody>
              {data.usage.map((row) => (
                <tr key={row.model} className="border-t border-border">
                  <td className="py-1.5">{data.models.find((model) => model.id === row.model)?.label ?? row.model}</td>
                  <td className="tabular py-1.5 text-right">{row.calls}</td>
                  <td className="tabular py-1.5 text-right">{cents(Math.round(row.costMicros / Math.max(1, row.calls)))}</td>
                  <td className="tabular py-1.5 text-right">{dollars(row.costMicros)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

function Compare({ models, usable }: { models: MealGuessModel[]; usable: (model: MealGuessModel) => boolean }) {
  const [chosen, setChosen] = useState<string[]>(() => models.filter((model) => usable(model) && model.inputPerMillion <= 0.2).map((model) => model.id));
  const [photo, setPhoto] = useState<{ url: string; base64: string } | null>(null);
  const [rows, setRows] = useState<MealGuessComparisonRow[] | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const action = useAction();

  return (
    <section className="card space-y-3 p-5">
      <h2 className="font-semibold">Compare models on one photo</h2>
      <p className="text-sm text-ink-muted">
        Each run costs what the calls cost (the table shows it). Weigh the plate for a true answer to compare against.
      </p>
      <div className="flex flex-wrap gap-2">
        {models.map((model) => (
          <label key={model.id} className={clsx('flex items-center gap-2 rounded-full border border-border px-3 py-1.5 text-xs', !usable(model) && 'opacity-40')}>
            <input
              type="checkbox"
              className="h-5 w-5 shrink-0 accent-accent-solid"
              disabled={!usable(model)}
              checked={chosen.includes(model.id)}
              onChange={(event) => setChosen((list) => (event.target.checked ? [...list, model.id] : list.filter((id) => id !== model.id)))}
            />
            {model.label}
          </label>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-ghost" onClick={() => file.current?.click()}>
          {photo ? 'Another photo' : 'Choose a photo'}
        </button>
        <input
          ref={file}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(event) => {
            const picked = event.target.files?.[0];
            event.target.value = '';
            if (!picked) return;
            void mealPhotoBase64(picked).then((base64) => {
              if (photo) URL.revokeObjectURL(photo.url);
              setPhoto({ url: URL.createObjectURL(picked), base64 });
              setRows(null);
            });
          }}
        />
        <button
          type="button"
          className="btn-primary"
          disabled={!photo || chosen.length === 0 || action.pending}
          onClick={() =>
            void action.run(async () => {
              if (!photo) return;
              setRows(await api.post<MealGuessComparisonRow[]>('/nutrition/meal-guess/admin/compare', { photo: photo.base64, models: chosen }));
            })
          }
        >
          {action.pending ? 'Reading…' : `Run ${chosen.length} model${chosen.length === 1 ? '' : 's'}`}
        </button>
        {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL, never uploaded. */}
        {photo && <img src={photo.url} alt="" className="h-14 w-14 rounded-xl object-cover" />}
      </div>
      {action.error && <ErrorNote message={action.error} />}
      {rows && (
        <div className="grid gap-3 sm:grid-cols-2">
          {rows.map((row) => (
            <article key={row.model.id} className="rounded-2xl border border-border p-3" aria-label={row.model.label}>
              <header className="flex items-baseline justify-between gap-2">
                <h3 className="text-sm font-semibold">{row.model.label}</h3>
                <span className="text-[11px] text-ink-faint">{PROVIDER[row.model.provider]}</span>
              </header>
              {row.error ? (
                <p className="mt-2 text-sm text-danger">{row.error}</p>
              ) : (
                <>
                  {row.usage && (
                    <p className="tabular mt-1 text-xs text-ink-muted">
                      {cents(row.usage.costMicros)} a photo · {dollars(row.usage.costMicros * 1000)} per 1,000 · {(row.usage.ms / 1000).toFixed(1)} s · {row.usage.inputTokens} in / {row.usage.outputTokens} out
                    </p>
                  )}
                  {row.guess?.note && <p className="mt-1 text-xs text-warning">{row.guess.note}</p>}
                  <ul className="mt-2 space-y-1 text-sm">
                    {row.guess?.items.map((item, index) => (
                      <li key={index} className="flex justify-between gap-2">
                        <span className="min-w-0 truncate">
                          {item.name}
                          <span className="ml-1 text-xs text-ink-faint">
                            {item.match.kind === 'own' ? '· yours' : item.match.kind === 'world' ? `· ${item.match.result.name}` : '· AI estimate'}
                          </span>
                        </span>
                        <span className="tabular shrink-0 text-ink-muted">
                          {item.amount} {item.unit} · {Math.round(item.confidence * 100)}%
                        </span>
                      </li>
                    ))}
                    {row.guess && row.guess.items.length === 0 && <li className="text-ink-muted">No food found.</li>}
                  </ul>
                </>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
