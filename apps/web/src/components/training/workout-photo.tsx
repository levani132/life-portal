'use client';

import { useRef, useState } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import type { SessionDetail } from '@life-portal/shared-types';
import { api } from '../../lib/api';
import { revalidate } from '../../lib/hooks';
import { putWorkoutPhoto, workoutPhotoDraft } from '../../lib/after-finish';
import { Modal } from '../ui';

/**
 * LP-116: a finished workout's photo on its page: tap to see it whole, change it or remove it, or
 * add one to a workout that has none. Kept for the person only (posting is separate).
 */
export function WorkoutPhotoPanel({ session }: { session: SessionDetail }) {
  const input = useRef<HTMLInputElement>(null);
  const [viewing, setViewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const photo = session.photo;
  const shown = photo?.photoUrl ?? photo?.thumbUrl;

  const choose = (file: File) => {
    setBusy(true);
    setError(null);
    void workoutPhotoDraft(file)
      .then((draft) => putWorkoutPhoto(session.id, draft))
      .then(() => revalidate('/training/sessions'))
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'The photo could not be kept.'))
      .finally(() => setBusy(false));
  };
  const remove = () => {
    setBusy(true);
    setError(null);
    void api
      .delete(`/training/sessions/${session.id}/photo`)
      .then(() => revalidate('/training/sessions'))
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'The photo could not be removed.'))
      .finally(() => setBusy(false));
  };

  return (
    <section aria-label="Workout photo">
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) choose(file);
        }}
      />
      {shown && photo ? (
        <>
          <button type="button" className="block w-full overflow-hidden rounded-xl" aria-label="Open the photo" onClick={() => setViewing(true)}>
            {/* eslint-disable-next-line @next/next/no-img-element -- a signed, expiring link. */}
            <img src={photo.thumbUrl ?? shown} alt="Workout photo" className="max-h-72 w-full object-cover" style={{ aspectRatio: `${photo.width} / ${photo.height}` }} />
          </button>
          <div className="mt-1.5 flex justify-end gap-1">
            <button type="button" className="btn-ghost px-2 text-xs" disabled={busy} onClick={() => input.current?.click()}>
              <ImagePlus size={14} aria-hidden /> Change
            </button>
            <button type="button" className="btn-ghost px-2 text-xs" disabled={busy} onClick={remove}>
              <Trash2 size={14} aria-hidden /> Remove
            </button>
          </div>
          <Modal open={viewing} onClose={() => setViewing(false)} title="Workout photo">
            {/* eslint-disable-next-line @next/next/no-img-element -- a signed, expiring link. */}
            <img src={shown} alt="Workout photo" className="w-full rounded-2xl" />
          </Modal>
        </>
      ) : (
        <button
          type="button"
          className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border py-3 text-sm font-medium text-ink-muted hover:border-accent/50 hover:text-accent"
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          <ImagePlus size={18} aria-hidden /> {busy ? 'Keeping your photo…' : 'Add a photo'}
        </button>
      )}
      {error && <p className="mt-1 text-xs text-danger">{error}</p>}
    </section>
  );
}
