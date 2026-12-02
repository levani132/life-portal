'use client';

import clsx from 'clsx';
import { useRef, useState } from 'react';
import { PROGRESS_ANGLE_INFO, type ProgressPhoto } from '@life-portal/shared-types';
import { diffDays, formatDay } from '@life-portal/shared-domain';
import { useApi } from '../../lib/hooks';
import { Modal, Select } from '../ui';
import { AnalyseButton } from './progress-analysis';

/**
 * Spec 055, Plus: two photos of the same angle, side by side or one over the other with a slider
 * to wipe between them. The other photo starts as the earliest, so "then and now" is one tap.
 */
export function ProgressCompare({ photo, others, onClose }: { photo: ProgressPhoto; others: ProgressPhoto[]; onClose: () => void }) {
  const sorted = [...others].sort((a, b) => (a.day < b.day ? -1 : 1));
  const [otherId, setOtherId] = useState(sorted[0].id);
  const [mode, setMode] = useState<'side' | 'slider'>('side');
  const [split, setSplit] = useState(50);
  const other = sorted.find((each) => each.id === otherId) ?? sorted[0];
  const [before, after] = other.day <= photo.day ? [other, photo] : [photo, other];
  const beforeFull = useApi<ProgressPhoto>(`/training/progress/photos/${before.id}`);
  const afterFull = useApi<ProgressPhoto>(`/training/progress/photos/${after.id}`);
  const beforeSrc = beforeFull.data?.photoUrl ?? before.thumbUrl;
  const afterSrc = afterFull.data?.photoUrl ?? after.thumbUrl;
  const box = useRef<HTMLDivElement>(null);
  const label = photo.angle ? PROGRESS_ANGLE_INFO[photo.angle].label : 'Progress photo';
  const gap = Math.abs(diffDays(before.day, after.day));
  const move = (clientX: number) => {
    const rect = box.current?.getBoundingClientRect();
    if (rect) setSplit(Math.min(100, Math.max(0, ((clientX - rect.left) / rect.width) * 100)));
  };

  return (
    <Modal open onClose={onClose} title={`Compare · ${label}`}>
      <div className="mb-3 flex gap-1 rounded-full border border-border p-1" role="group" aria-label="How to compare">
        {(['side', 'slider'] as const).map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={mode === option}
            onClick={() => setMode(option)}
            className={clsx('flex-1 rounded-full px-3 py-1.5 text-sm font-medium', mode === option ? 'bg-ink text-surface' : 'text-ink-muted')}
          >
            {option === 'side' ? 'Side by side' : 'Slider'}
          </button>
        ))}
      </div>
      {mode === 'side' ? (
        <div className="grid grid-cols-2 gap-2">
          {[before, after].map((each, index) => (
            <figure key={each.id}>
              {/* eslint-disable-next-line @next/next/no-img-element -- a signed, expiring link. */}
              <img src={(index === 0 ? beforeSrc : afterSrc) ?? ''} alt={`${label}, ${formatDay(each.day)}`} className="aspect-[3/4] w-full rounded-xl object-cover" />
              <figcaption className="mt-1 text-center text-xs text-ink-muted">{formatDay(each.day)}</figcaption>
            </figure>
          ))}
        </div>
      ) : (
        <div
          ref={box}
          className="relative aspect-[3/4] w-full touch-none select-none overflow-hidden rounded-xl"
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            move(event.clientX);
          }}
          onPointerMove={(event) => {
            if (event.buttons || event.pointerType === 'touch') move(event.clientX);
          }}
          data-no-tab-swipe
          aria-label="Drag to wipe between the two photos"
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- a signed, expiring link. */}
          <img src={afterSrc ?? ''} alt={`${label}, ${formatDay(after.day)}`} className="absolute inset-0 h-full w-full object-cover" draggable={false} />
          <div className="absolute inset-0 overflow-hidden" style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- a signed, expiring link. */}
            <img src={beforeSrc ?? ''} alt={`${label}, ${formatDay(before.day)}`} className="h-full w-full object-cover" draggable={false} />
          </div>
          <div className="absolute inset-y-0 w-0.5 bg-surface shadow" style={{ left: `${split}%` }} aria-hidden />
          <span className="absolute left-2 top-2 rounded bg-surface/80 px-1.5 text-[11px] font-semibold text-ink">{formatDay(before.day)}</span>
          <span className="absolute right-2 top-2 rounded bg-surface/80 px-1.5 text-[11px] font-semibold text-ink">{formatDay(after.day)}</span>
        </div>
      )}
      <p className="mt-2 text-center text-xs text-ink-faint">
        {gap === 0 ? 'Same day' : `${gap} ${gap === 1 ? 'day' : 'days'} apart`}
      </p>
      <AnalyseButton key={`${before.id}:${after.id}`} before={before} after={after} />
      {sorted.length > 1 && (
        <Select className="mt-2" value={otherId} onChange={(event) => setOtherId(event.target.value)} aria-label="Compare with">
          {sorted.map((each) => (
            <option key={each.id} value={each.id}>
              Compare with {formatDay(each.day)}
            </option>
          ))}
        </Select>
      )}
    </Modal>
  );
}
