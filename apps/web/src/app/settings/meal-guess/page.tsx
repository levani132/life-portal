'use client';

import clsx from 'clsx';
import { useMemo, useRef, useState } from 'react';
import type { MealGuessAdmin, MealGuessComparisonRow, MealGuessModel, MealGuessRun, PortalState } from '@life-portal/shared-types';
import { AppShell } from '../../../components/app-shell';
import { PageHeader } from '../../../components/page-header';
import { ErrorNote, Field, Select, Spinner } from '../../../components/ui';
import { api } from '../../../lib/api';
import { useAction, useApi } from '../../../lib/hooks';
import { mealPhotoBase64, mealThumbDataUrl } from '../../../lib/media';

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

/** A photo waiting in the comparison queue. */
interface QueuedPhoto {
  key: string;
  label: string;
  url: string;
  base64: string;
  thumb: string;
  expected?: string[];
}

interface TestPhoto {
  file: string;
  label: string;
  expected: string[];
  credit: string;
}

/** Whether a model's answer named an expected food: `egg|eggs` style alternatives, any word match. */
function found(expected: string, row: MealGuessComparisonRow): boolean {
  const names = (row.guess?.items ?? []).map((item) => `${item.name} ${item.searchTerm}`.toLowerCase());
  return expected
    .toLowerCase()
    .split('|')
    .some((option) => names.some((name) => name.includes(option.trim())));
}

/**
 * Spec 052: several photos through several models, one photo at a time (so no provider is
 * flooded), each saved as a run. The summary scores every model across the batch: cost, time and,
 * for photos with known contents (the built-in test set), how many of the foods it found.
 */
function Compare({ models, usable }: { models: MealGuessModel[]; usable: (model: MealGuessModel) => boolean }) {
  const [chosen, setChosen] = useState<string[]>(() => models.filter((model) => usable(model)).map((model) => model.id));
  const [queue, setQueue] = useState<QueuedPhoto[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [batchId, setBatchId] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const runs = useApi<MealGuessRun[]>('/nutrition/meal-guess/admin/runs');
  const file = useRef<HTMLInputElement>(null);
  const [loadingSet, setLoadingSet] = useState(false);

  async function add(files: { blob: Blob; label: string; expected?: string[] }[]) {
    const prepared = await Promise.all(
      files.map(async (item) => ({
        key: `${item.label}-${Math.random().toString(36).slice(2, 8)}`,
        label: item.label,
        url: URL.createObjectURL(item.blob),
        base64: await mealPhotoBase64(item.blob),
        thumb: await mealThumbDataUrl(item.blob),
        ...(item.expected ? { expected: item.expected } : {}),
      })),
    );
    setQueue((list) => [...list, ...prepared]);
  }

  async function loadTestSet() {
    setLoadingSet(true);
    setProblem(null);
    try {
      const set = (await (await fetch('/meal-tests/manifest.json')).json()) as TestPhoto[];
      const files = await Promise.all(set.map(async (photo) => ({ blob: await (await fetch(`/meal-tests/${photo.file}`)).blob(), label: photo.label, expected: photo.expected })));
      await add(files);
    } catch {
      setProblem('The test set could not be loaded.');
    } finally {
      setLoadingSet(false);
    }
  }

  async function run() {
    const id = `b${Date.now().toString(36)}`;
    setBatchId(id);
    setProblem(null);
    setProgress({ done: 0, total: queue.length });
    for (const [index, photo] of queue.entries()) {
      try {
        await api.post<MealGuessComparisonRow[]>('/nutrition/meal-guess/admin/compare', {
          photo: photo.base64,
          models: chosen,
          batchId: id,
          label: photo.label,
          thumb: photo.thumb,
          ...(photo.expected ? { expected: photo.expected } : {}),
        });
      } catch (caught) {
        setProblem(`${photo.label}: ${caught instanceof Error ? caught.message : 'failed'}`);
      }
      setProgress({ done: index + 1, total: queue.length });
      await runs.mutate();
    }
    queue.forEach((photo) => URL.revokeObjectURL(photo.url));
    setQueue([]);
    setProgress(null);
  }

  const batches = useMemo(() => {
    const groups = new Map<string, MealGuessRun[]>();
    for (const runRow of runs.data ?? []) groups.set(runRow.batchId, [...(groups.get(runRow.batchId) ?? []), runRow]);
    return [...groups.entries()].map(([id, list]) => ({ id, runs: [...list].reverse(), at: list[list.length - 1].createdAt }));
  }, [runs.data]);
  const shown = batches.find((batch) => batch.id === batchId) ?? null;
  const running = !!progress;

  return (
    <section className="card space-y-3 p-5">
      <h2 className="font-semibold">Compare models</h2>
      <p className="text-sm text-ink-muted">
        Add photos (or the test set of 10 meals with known contents), tick models and run. Each photo goes through every ticked model; every run is kept below. The cost of a run is what the calls cost.
      </p>
      <div className="flex flex-wrap gap-2">
        {models.map((model) => (
          <label key={model.id} className={clsx('flex items-center gap-2 rounded-full border border-border px-3 py-1.5 text-xs', !usable(model) && 'opacity-40')}>
            <input
              type="checkbox"
              className="h-5 w-5 shrink-0 accent-accent-solid"
              disabled={!usable(model) || running}
              checked={chosen.includes(model.id)}
              onChange={(event) => setChosen((list) => (event.target.checked ? [...list, model.id] : list.filter((id) => id !== model.id)))}
            />
            {model.label}
          </label>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-ghost" disabled={running} onClick={() => file.current?.click()}>
          Add photos
        </button>
        <button type="button" className="btn-ghost" disabled={running || loadingSet} onClick={() => void loadTestSet()}>
          {loadingSet ? 'Loading…' : 'Add the test set (10)'}
        </button>
        <input
          ref={file}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(event) => {
            const picked = [...(event.target.files ?? [])];
            event.target.value = '';
            void add(picked.map((blob) => ({ blob, label: blob.name.replace(/\.[^.]+$/, '') })));
          }}
        />
        <button type="button" className="btn-primary" disabled={queue.length === 0 || chosen.length === 0 || running} onClick={() => void run()}>
          {running ? `Running ${progress.done}/${progress.total}…` : `Run ${queue.length} photo${queue.length === 1 ? '' : 's'} × ${chosen.length} model${chosen.length === 1 ? '' : 's'}`}
        </button>
        {queue.length > 0 && !running && (
          <button type="button" className="btn-ghost" onClick={() => setQueue([])}>
            Clear
          </button>
        )}
      </div>
      {queue.length > 0 && (
        <div className="flex flex-wrap gap-1.5" aria-label="Photos to run">
          {queue.map((photo) => (
            // eslint-disable-next-line @next/next/no-img-element -- a local object URL.
            <img key={photo.key} src={photo.url} alt={photo.label} title={photo.label} className="h-12 w-12 rounded-lg object-cover" />
          ))}
        </div>
      )}
      <p className="text-[11px] text-ink-faint">
        Test set photos: Wikimedia Commons, under their own licences (
        <a className="underline" href="/meal-tests/CREDITS.md" target="_blank" rel="noreferrer">
          credits
        </a>
        ).
      </p>
      {problem && <ErrorNote message={problem} />}

      {shown && <BatchResults runs={shown.runs} models={models} />}

      <div className="space-y-1.5 border-t border-border pt-3">
        <h3 className="text-sm font-semibold">Past runs</h3>
        {batches.length === 0 && <p className="text-sm text-ink-muted">None yet.</p>}
        {batches.map((batch) => (
          <div key={batch.id} className={clsx('flex items-center gap-2 rounded-xl px-2 py-1.5 text-sm', batch.id === batchId && 'bg-ink/5')}>
            <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => setBatchId(batch.id === batchId ? null : batch.id)}>
              <span className="flex shrink-0 -space-x-2">
                {batch.runs.slice(0, 4).map((runRow) =>
                  runRow.thumb ? (
                    // eslint-disable-next-line @next/next/no-img-element -- a stored thumbnail.
                    <img key={runRow.id} src={runRow.thumb} alt="" className="h-7 w-7 rounded-md border border-surface object-cover" />
                  ) : null,
                )}
              </span>
              <span className="min-w-0 truncate">
                {new Date(batch.at).toLocaleString()} · {batch.runs.length} photo{batch.runs.length === 1 ? '' : 's'} · {dollars(batch.runs.reduce((sum, runRow) => sum + runRow.rows.reduce((inner, row) => inner + (row.usage?.costMicros ?? 0), 0), 0))}
              </span>
            </button>
            <button
              type="button"
              className="shrink-0 text-xs text-ink-faint hover:text-danger"
              onClick={() =>
                void api.delete(`/nutrition/meal-guess/admin/runs/${batch.id}`).then(() => {
                  if (batch.id === batchId) setBatchId(null);
                  return runs.mutate();
                })
              }
            >
              Delete
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}

/** One batch: a score per model, then each photo with every model's answer. */
function BatchResults({ runs, models }: { runs: MealGuessRun[]; models: MealGuessModel[] }) {
  const ids = [...new Set(runs.flatMap((runRow) => runRow.rows.map((row) => row.model.id)))];
  const used = models.filter((model) => ids.includes(model.id));
  const summary = used.map((model) => {
    const rows = runs.map((runRow) => ({ runRow, row: runRow.rows.find((row) => row.model.id === model.id) })).filter((pair) => pair.row);
    const ok = rows.filter((pair) => pair.row?.usage);
    const cost = ok.reduce((sum, pair) => sum + (pair.row?.usage?.costMicros ?? 0), 0);
    const seconds = ok.reduce((sum, pair) => sum + (pair.row?.usage?.ms ?? 0), 0) / Math.max(1, ok.length) / 1000;
    const scored = rows.filter((pair) => pair.runRow.expected?.length && pair.row);
    const expectedTotal = scored.reduce((sum, pair) => sum + (pair.runRow.expected?.length ?? 0), 0);
    const foundTotal = scored.reduce((sum, pair) => sum + (pair.runRow.expected ?? []).filter((item) => found(item, pair.row as MealGuessComparisonRow)).length, 0);
    return { model, photos: rows.length, failed: rows.length - ok.length, cost, perPhoto: Math.round(cost / Math.max(1, ok.length)), seconds, found: expectedTotal ? foundTotal / expectedTotal : undefined };
  });
  return (
    <div className="space-y-3">
      <div className="overflow-x-auto" data-no-tab-swipe>
        <table className="w-full min-w-[30rem] text-sm">
          <thead className="text-left text-xs text-ink-faint">
            <tr>
              <th className="py-1 font-medium">Model</th>
              <th className="py-1 text-right font-medium">Found</th>
              <th className="py-1 text-right font-medium">Per photo</th>
              <th className="py-1 text-right font-medium">Per 1,000</th>
              <th className="py-1 text-right font-medium">Time</th>
              <th className="py-1 text-right font-medium">Failed</th>
            </tr>
          </thead>
          <tbody>
            {summary.map((row) => (
              <tr key={row.model.id} className="border-t border-border">
                <td className="py-1.5">{row.model.label}</td>
                <td className="tabular py-1.5 text-right">{row.found === undefined ? '–' : `${Math.round(row.found * 100)}%`}</td>
                <td className="tabular py-1.5 text-right">{cents(row.perPhoto)}</td>
                <td className="tabular py-1.5 text-right">{dollars(row.perPhoto * 1000)}</td>
                <td className="tabular py-1.5 text-right">{row.seconds.toFixed(1)} s</td>
                <td className={clsx('tabular py-1.5 text-right', row.failed > 0 && 'text-danger')}>{row.failed}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-1 text-[11px] text-ink-faint">Found: of the foods each test photo is known to show, how many the model named. Amber names are below that model's own "not sure" threshold.</p>
      </div>
      {runs.map((runRow) => (
        <article key={runRow.id} className="rounded-2xl border border-border p-3" aria-label={runRow.label}>
          <header className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- a stored thumbnail. */}
            {runRow.thumb && <img src={runRow.thumb} alt="" className="h-14 w-14 shrink-0 rounded-xl object-cover" />}
            <div className="min-w-0">
              <h3 className="truncate text-sm font-semibold">{runRow.label}</h3>
              {runRow.expected && <p className="text-xs text-ink-muted">Shows: {runRow.expected.map((item) => item.split('|')[0]).join(', ')}</p>}
            </div>
          </header>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {runRow.rows.map((row) => (
              <div key={row.model.id} className="rounded-xl bg-ink/5 p-2">
                <p className="flex justify-between gap-2 text-xs font-semibold">
                  <span>{row.model.label}</span>
                  {row.usage && <span className="tabular font-normal text-ink-faint">{cents(row.usage.costMicros)} · {(row.usage.ms / 1000).toFixed(1)} s</span>}
                </p>
                {row.error ? (
                  <p className="mt-1 text-xs text-danger">{row.error}</p>
                ) : (
                  <ul className="mt-1 space-y-0.5 text-xs">
                    {row.guess?.items.map((item, index) => (
                      <li key={index} className="flex justify-between gap-2">
                        <span className={clsx('min-w-0 truncate', row.guess && item.confidence < (row.guess.unsureBelow ?? 0.5) && 'text-warning')}>{item.name}</span>
                        <span className="tabular shrink-0 text-ink-muted">
                          {item.amount} {item.unit} · {Math.round(item.confidence * 100)}%
                        </span>
                      </li>
                    ))}
                    {row.guess?.looksEaten && <li className="pt-0.5 text-warning">Looks eaten</li>}
                    {row.guess?.questions?.map((question, index) => (
                      <li key={`q${index}`} className="pt-0.5 text-accent">
                        Asks: {question.text}
                        {question.choices.length ? ` (${question.choices.join(' / ')})` : ''}
                        {question.wantsPhoto ? ' · wants a photo' : ''}
                      </li>
                    ))}
                    {runRow.expected && (
                      <li className="pt-0.5 text-ink-faint">
                        Missed: {runRow.expected.filter((item) => !found(item, row)).map((item) => item.split('|')[0]).join(', ') || 'nothing'}
                      </li>
                    )}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </article>
      ))}
    </div>
  );
}
