'use client';

import { useState } from 'react';
import { Sparkles, Trash2 } from 'lucide-react';
import { PROGRESS_ANGLE_INFO, type ProgressAnalysis, type ProgressAnalysisAccess, type ProgressPhoto, type ProgressPhotoTrend } from '@life-portal/shared-types';
import { formatDay } from '@life-portal/shared-domain';
import { api } from '../../lib/api';
import { revalidate, useApi } from '../../lib/hooks';
import { todayLocal } from '../../lib/local-day';
import { PROVIDER_NAME } from '../../lib/meal-guess';
import { ErrorNote, Modal } from '../ui';

const TREND: Record<'bodyFat' | 'muscle', Record<ProgressPhotoTrend, string>> = {
  bodyFat: { lower: 'Looks leaner', similar: 'Body fat looks similar', higher: 'Looks softer', unclear: 'Body fat: hard to tell' },
  muscle: { higher: 'More muscle', similar: 'Muscle looks similar', lower: 'Less muscle', unclear: 'Muscle: hard to tell' },
};

/**
 * Spec 055, paid Plus only: "Analyse with AI" for two photos being compared. Asks every time,
 * naming the company that will see the two photos; the answer is estimates in words.
 */
export function AnalyseButton({ before, after }: { before: ProgressPhoto; after: ProgressPhoto }) {
  const access = useApi<ProgressAnalysisAccess>(`/training/progress/analysis?today=${todayLocal()}`);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ProgressAnalysis | null>(null);
  if (!access.data) return null;
  if (!access.data.available) return <p className="mt-3 text-center text-xs text-ink-faint">{access.data.message}</p>;
  const provider = access.data.provider ? PROVIDER_NAME[access.data.provider] : 'the AI provider';
  return (
    <div className="mt-3">
      {result ? (
        <AnalysisCard analysis={result} />
      ) : (
        <button type="button" className="btn-primary w-full justify-center" disabled={busy} onClick={() => setAsking(true)}>
          <Sparkles size={16} aria-hidden /> {busy ? 'Comparing…' : 'Analyse with AI'}
        </button>
      )}
      {error && <ErrorNote message={error} />}
      <Modal open={asking} onClose={() => setAsking(false)} title="Send these two photos?">
        <div className="space-y-3 text-sm">
          <p>
            These two photos go to <strong>{provider}</strong> to be compared, once. Not your name, account or anything else. They do not keep them for us and do not train on them.
          </p>
          <p className="text-xs text-ink-faint">You get estimates in words, never numbers. It counts as one photo of this month&apos;s.</p>
          <button
            type="button"
            className="btn-primary w-full justify-center"
            onClick={() => {
              setAsking(false);
              setBusy(true);
              setError(null);
              api
                .post<ProgressAnalysis>(`/training/progress/analyses?today=${todayLocal()}`, { beforeId: before.id, afterId: after.id, consent: true })
                .then((done) => {
                  setResult(done);
                  void revalidate('/training/progress/analyses');
                })
                .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'The photos could not be compared.'))
                .finally(() => setBusy(false));
            }}
          >
            Agree and compare
          </button>
        </div>
      </Modal>
    </div>
  );
}

export function AnalysisCard({ analysis, onDelete }: { analysis: ProgressAnalysis; onDelete?: () => void }) {
  return (
    <article className="space-y-2 rounded-xl border border-border p-3 text-sm">
      <header className="flex items-start gap-2">
        <Sparkles size={16} className="mt-0.5 shrink-0 text-accent" aria-hidden />
        <p className="min-w-0 flex-1 text-xs text-ink-muted">
          {analysis.angle ? `${PROGRESS_ANGLE_INFO[analysis.angle].label} · ` : ''}
          {formatDay(analysis.beforeDay)} → {formatDay(analysis.afterDay)}
        </p>
        {onDelete && (
          <button type="button" aria-label="Delete this analysis" className="btn-ghost -m-1 px-1.5" onClick={onDelete}>
            <Trash2 size={14} />
          </button>
        )}
      </header>
      <div className="flex flex-wrap gap-1.5">
        <span className="rounded-full bg-accent-solid/10 px-2 py-0.5 text-xs font-medium text-accent">{TREND.bodyFat[analysis.bodyFat]}</span>
        <span className="rounded-full bg-accent-solid/10 px-2 py-0.5 text-xs font-medium text-accent">{TREND.muscle[analysis.muscle]}</span>
      </div>
      <p>{analysis.summary}</p>
      {analysis.areas.length > 0 && (
        <ul className="space-y-0.5 text-xs">
          {analysis.areas.map((area) => (
            <li key={area.area}>
              <span className="font-semibold">{area.area}:</span> <span className="text-ink-muted">{area.change}</span>
            </li>
          ))}
        </ul>
      )}
      {analysis.photoNotes && <p className="text-xs text-warning">{analysis.photoNotes}</p>}
      <p className="text-[11px] text-ink-faint">An AI estimate from two photos, not a measurement.</p>
    </article>
  );
}

/** Earlier analyses, newest first (Plus). */
export function AnalysesList() {
  const list = useApi<ProgressAnalysis[]>('/training/progress/analyses');
  if (!list.data?.length) return null;
  return (
    <section className="space-y-2" aria-label="AI analyses">
      <h2 className="text-sm font-semibold">AI analyses</h2>
      {list.data.map((analysis) => (
        <AnalysisCard key={analysis.id} analysis={analysis} onDelete={() => void api.delete(`/training/progress/analyses/${analysis.id}`).then(() => list.mutate())} />
      ))}
    </section>
  );
}
