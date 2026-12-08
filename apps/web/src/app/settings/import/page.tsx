'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import { MUSCLES, type Muscle, type WorkoutImportMatch, type WorkoutImportResult } from '@life-portal/shared-types';
import { guessImportedExercise, isAssistedName, parseWorkoutFile, type ImportWeightUnit, type ParsedWorkoutFile, type WorkoutImportSource } from '@life-portal/shared-domain';
import { AppShell, PageHeader } from '../../../components/app-shell';
import { ErrorNote, Select } from '../../../components/ui';
import { api } from '../../../lib/api';
import { revalidate } from '../../../lib/hooks';

const SOURCES: { id: WorkoutImportSource; name: string; how: string }[] = [
  { id: 'liftoff', name: 'Liftoff', how: 'In Liftoff: Settings → Export data. Save the CSV file.' },
  { id: 'strong', name: 'Strong', how: 'In Strong: Settings → Export data (CSV). Save the file.' },
  { id: 'hevy', name: 'Hevy', how: 'In Hevy: Profile → Settings → Export & Import Data → Export workouts.' },
];
const BATCH = 50;
const NEW = 'new';

/** One exercise name from the file and what it becomes here. */
interface Choice {
  match: WorkoutImportMatch;
  pick: string;
  muscle?: Muscle;
}

export default function ImportPage() {
  return (
    <AppShell>
      <div className="mx-auto max-w-2xl">
        <PageHeader title="Import workouts" subtitle="Bring your history from another app: every workout and set, with your records." />
        <Importer />
      </div>
    </AppShell>
  );
}

/**
 * Spec 060: the file is read here, on the device, and never uploaded: only the workouts it
 * holds are sent, in batches. Each exercise name is matched to ours (the person can change it,
 * or keep it as their own). Imported workouts are history and records only: never levels,
 * ranks, badges, challenges or posts. Importing the same file again adds nothing.
 */
function Importer() {
  const [source, setSource] = useState<WorkoutImportSource>('liftoff');
  const [text, setText] = useState<string | null>(null);
  const [unit, setUnit] = useState<ImportWeightUnit | undefined>(undefined);
  const [file, setFile] = useState<ParsedWorkoutFile | null>(null);
  const [choices, setChoices] = useState<Choice[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<WorkoutImportResult | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const read = async (content: string, chosenUnit?: ImportWeightUnit) => {
    setError(null);
    setDone(null);
    try {
      const parsed = parseWorkoutFile(content, chosenUnit);
      if (!parsed.workouts.length) throw new Error('No workouts were found in this file.');
      setFile(parsed);
      setUnit(parsed.unit);
      if (!chosenUnit) {
        setBusy('Matching exercises…');
        const names = [...new Set(parsed.workouts.flatMap((workout) => workout.exercises.map((exercise) => exercise.name)))];
        const matches = await api.post<WorkoutImportMatch[]>('/training/import/match', { names });
        setChoices(
          matches.map((match) => {
            const guess = guessImportedExercise(match.name, setsOf(parsed, match.name));
            return { match, pick: match.suggestions[0]?.id ?? NEW, ...(guess.primaryMuscles[0] ? { muscle: guess.primaryMuscles[0] as Muscle } : {}) };
          }),
        );
      }
    } catch (caught) {
      setFile(null);
      setError(caught instanceof Error ? caught.message : 'The file could not be read.');
    } finally {
      setBusy(null);
    }
  };

  const missingMuscle = choices.some((choice) => choice.pick === NEW && !choice.muscle);

  async function run() {
    if (!file) return;
    setError(null);
    try {
      // Own exercises first, for the names that match none of ours.
      const ids = new Map<string, string>();
      for (const choice of choices) {
        if (choice.pick !== NEW) {
          ids.set(choice.match.name, choice.pick);
          continue;
        }
        setBusy(`Adding ${choice.match.name}…`);
        const guess = guessImportedExercise(choice.match.name, setsOf(file, choice.match.name));
        const made = await api.post<{ id: string }>('/training/exercises', {
          name: choice.match.name,
          primaryMuscles: [choice.muscle],
          equipmentType: guess.equipmentType,
          measure: guess.measure,
        });
        ids.set(choice.match.name, made.id);
      }
      const total: WorkoutImportResult = { created: 0, skipped: 0, sets: 0 };
      for (let from = 0; from < file.workouts.length; from += BATCH) {
        setBusy(`Importing workouts ${from + 1}–${Math.min(from + BATCH, file.workouts.length)} of ${file.workouts.length}…`);
        const batch = file.workouts.slice(from, from + BATCH).map(({ day: _day, ...workout }) => ({
          ...workout,
          exercises: workout.exercises.map((exercise) => ({ exerciseId: ids.get(exercise.name), sets: exercise.sets, ...(isAssistedName(exercise.name) ? { assisted: true } : {}) })),
        }));
        const result = await api.post<WorkoutImportResult>('/training/import', { source, tzOffsetMinutes: new Date().getTimezoneOffset(), workouts: batch });
        total.created += result.created;
        total.skipped += result.skipped;
        total.sets += result.sets;
      }
      await Promise.all([revalidate('/training'), revalidate('/training/sessions')]);
      setDone(total);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The import stopped. Run it again: what was imported is kept, and nothing is doubled.');
    } finally {
      setBusy(null);
    }
  }

  const sets = file?.workouts.reduce((n, workout) => n + workout.exercises.reduce((m, exercise) => m + exercise.sets.length, 0), 0) ?? 0;
  const firstWeight = file?.workouts.flatMap((w) => w.exercises.flatMap((e) => e.sets)).find((set) => set.weightGrams)?.weightGrams;

  return (
    <div className="space-y-4">
      <section className="card space-y-3 p-5">
        <h2 className="font-semibold">1. Export from your app</h2>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Which app">
          {SOURCES.map((each) => (
            <button
              key={each.id}
              type="button"
              aria-pressed={source === each.id}
              onClick={() => setSource(each.id)}
              className={`rounded-full border px-3.5 py-1.5 text-sm font-medium ${source === each.id ? 'border-transparent bg-accent-solid text-on-accent' : 'border-border text-ink-muted'}`}
            >
              {each.name}
            </button>
          ))}
        </div>
        <p className="text-sm text-ink-muted">{SOURCES.find((each) => each.id === source)?.how}</p>
      </section>

      <section className="card space-y-3 p-5">
        <h2 className="font-semibold">2. Choose the file</h2>
        <input
          ref={input}
          type="file"
          accept=".csv,.tsv,.txt,text/csv,text/plain"
          className="hidden"
          onChange={(event) => {
            const chosen = event.target.files?.[0];
            event.target.value = '';
            if (!chosen) return;
            void chosen.text().then((content) => {
              setText(content);
              void read(content);
            });
          }}
        />
        <button type="button" className="btn-ghost" onClick={() => input.current?.click()} disabled={!!busy}>
          Choose file
        </button>
        <p className="text-xs text-ink-faint">The file is read on this device and is not uploaded or kept; only the workouts in it are saved to your history.</p>
        {error && <ErrorNote message={error} />}
      </section>

      {file && (
        <section className="card space-y-4 p-5">
          <h2 className="font-semibold">3. Check and import</h2>
          <p className="text-sm">
            <strong>{file.workouts.length}</strong> workouts, <strong>{sets}</strong> sets, from {file.workouts[0].day} to {file.workouts.at(-1)?.day}.
          </p>
          {!file.unitStated && (
            <label className="block text-sm">
              <span className="text-ink-muted">Weights in the file are in</span>{' '}
              <Select
                aria-label="Weight unit in the file"
                value={unit}
                onChange={(event) => {
                  const next = event.target.value as ImportWeightUnit;
                  setUnit(next);
                  if (text) void read(text, next);
                }}
              >
                <option value="kg">kilograms</option>
                <option value="lb">pounds</option>
              </Select>
              {firstWeight && <span className="ml-2 text-xs text-ink-faint">(the first weight reads as {(firstWeight / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 })} kg)</span>}
            </label>
          )}
          <div>
            <h3 className="text-sm font-semibold">Exercises</h3>
            <p className="mt-0.5 text-xs text-ink-muted">Each name is matched to one of ours. Change it if it is wrong, or keep it as your own exercise.</p>
            <ul className="mt-3 divide-y divide-border rounded-xl border border-border">
              {choices.map((choice, index) => (
                <li key={choice.match.name} className="space-y-2 px-3 py-2.5">
                  <p className="text-sm font-medium">{choice.match.name}</p>
                  <div className="flex flex-wrap gap-2">
                    <Select
                      aria-label={`${choice.match.name} becomes`}
                      className="min-w-0 flex-1"
                      value={choice.pick}
                      onChange={(event) => setChoices((all) => all.map((each, i) => (i === index ? { ...each, pick: event.target.value } : each)))}
                    >
                      {choice.match.suggestions.map((suggestion) => (
                        <option key={suggestion.id} value={suggestion.id}>
                          {suggestion.name}
                          {suggestion.isOwn ? ' (yours)' : ''}
                        </option>
                      ))}
                      <option value={NEW}>Keep as my own exercise</option>
                    </Select>
                    {choice.pick === NEW && (
                      <Select
                        aria-label={`${choice.match.name}: main muscle`}
                        value={choice.muscle ?? ''}
                        onChange={(event) => setChoices((all) => all.map((each, i) => (i === index ? { ...each, muscle: event.target.value as Muscle } : each)))}
                      >
                        <option value="" disabled>
                          Main muscle
                        </option>
                        {MUSCLES.map((muscle) => (
                          <option key={muscle} value={muscle}>
                            {muscle.replace('_', ' ')}
                          </option>
                        ))}
                      </Select>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </div>
          <p className="text-xs text-ink-faint">
            Imported workouts are your history and records. They do not count toward levels, ranks, badges or challenges, and are never shown to others. Importing the same file again adds nothing.
          </p>
          {busy ? (
            <p role="status" className="text-sm text-ink-muted">
              {busy}
            </p>
          ) : done ? (
            <p role="status" className="text-sm">
              Imported {done.created} {done.created === 1 ? 'workout' : 'workouts'} ({done.sets} sets){done.skipped ? `; ${done.skipped} were already here` : ''}.{' '}
              <Link href="/training" className="text-accent hover:underline">
                See your history
              </Link>
            </p>
          ) : (
            <button type="button" className="btn-primary w-full justify-center" disabled={missingMuscle} onClick={() => void run()}>
              Import {file.workouts.length} workouts
            </button>
          )}
          {missingMuscle && !busy && <p className="text-xs text-warning">Choose the main muscle for each exercise you keep as your own.</p>}
        </section>
      )}
    </div>
  );
}

function setsOf(file: ParsedWorkoutFile, name: string) {
  return file.workouts.flatMap((workout) => workout.exercises.filter((exercise) => exercise.name === name).flatMap((exercise) => exercise.sets));
}
