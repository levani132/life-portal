'use client';

import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import type { FoodPost, PortalState, PostPreview, PostSelection, TrainingPostPreview, TrainingPostSelection } from '@life-portal/shared-types';
import { api } from '../lib/api';
import { revalidate, useApi } from '../lib/hooks';
import { newPostHref, newTrainingPostHref } from '../lib/new-post';
import { messagingAvailable } from './messages';
import { PostShareSheet } from './post-share-sheet';

/** What can be shared before it is a post: something from Food, or from Training. */
export type ShareSelection = { source: PostSelection; training?: never } | { training: TrainingPostSelection; source?: never };

/**
 * The link-only post that sending or linking an item makes: private, on no wall and in no feed,
 * built by the server from the selection exactly as the new post page would (the preview's hash
 * first), with copying allowed for a plan. Read back for its link key.
 */
async function makeLinkOnlyPost(selection: ShareSelection): Promise<FoodPost> {
  const body: Record<string, unknown> = { title: '', caption: '', audience: 'private', linkOnly: true, requestId: crypto.randomUUID() };
  if (selection.source) {
    body['source'] = selection.source;
    body['previewHash'] = (await api.post<PostPreview>('/posts/preview', { source: selection.source })).previewHash;
  } else {
    body['training'] = selection.training;
    body['trainingHash'] = (await api.post<TrainingPostPreview>('/posts/preview', { training: selection.training })).trainingHash;
    body['allowCopy'] = true;
  }
  const { id } = await api.post<{ id: string }>('/posts', body);
  void revalidate('/posts');
  return api.get<FoodPost>(`/posts/${id}`);
}

/**
 * The Share sheet for something that is not a post yet (owner, 2026-12-07): send it straight to a
 * friend (it arrives in the chat, whole), copy a link, or "Post" for the new post page and the wall.
 * Portalled to `<body>` so no glass card or moving tab becomes its box.
 */
export function ShareItemSheet({ selection, title, onClose }: { selection: ShareSelection; title: string; onClose: () => void }) {
  const router = useRouter();
  const access = useApi<PortalState>('/portal').data?.access;
  if (typeof document === 'undefined') return null;
  return createPortal(
    <PostShareSheet
      item={{
        title,
        make: () => makeLinkOnlyPost(selection),
        onPostToWall: () => router.push(selection.source ? newPostHref(selection.source) : newTrainingPostHref(selection.training)),
      }}
      canMessage={messagingAvailable(access)}
      onClose={onClose}
    />,
    document.body,
  );
}
