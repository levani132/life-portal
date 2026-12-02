'use client';
import { AppShell } from '../../../components/app-shell';
import { ProgressPhotos } from '../../../components/training/progress-photos';

/** Spec 055: progress photos. Reached from Training → History and from a workout's summary. */
export default function ProgressPhotosPage() {
  return (
    <AppShell>
      <ProgressPhotos />
    </AppShell>
  );
}
