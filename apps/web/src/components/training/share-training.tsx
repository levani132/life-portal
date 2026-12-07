'use client';

import { useState } from 'react';
import clsx from 'clsx';
import { Share2 } from 'lucide-react';
import type { PortalState, TrainingPostSelection } from '@life-portal/shared-types';
import { useApi } from '../../lib/hooks';
import { ShareItemSheet } from '../share-item';

/** Whether this member can share from Training (spec 036): posts, Training and its sharing switch. */
export function useCanShareTraining(): boolean {
  const access = useApi<PortalState>('/portal').data?.access;
  return !!access && access.social && access.nutrition && access.foodPosts && access.training && access.trainingPosts;
}

/**
 * Opens the Share sheet for something from Training (owner, 2026-12-07): send it straight to a
 * friend, copy a link, or "Post" for the new post page, where what is shared and with whom is
 * decided on a preview. Renders nothing without the feature.
 */
export function ShareTrainingLink({
  selection,
  label = 'Share',
  title,
  iconOnly = false,
  className,
}: {
  selection: TrainingPostSelection;
  label?: string;
  /** What is shared, for the sheet's name (the plan's or workout's). */
  title?: string;
  iconOnly?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  if (!useCanShareTraining()) return null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={clsx(className)} aria-label={iconOnly ? label : undefined} title={iconOnly ? label : undefined}>
        <Share2 className="h-4 w-4" aria-hidden />
        {!iconOnly && <> {label}</>}
      </button>
      {open && <ShareItemSheet selection={{ training: selection }} title={title ?? label} onClose={() => setOpen(false)} />}
    </>
  );
}
