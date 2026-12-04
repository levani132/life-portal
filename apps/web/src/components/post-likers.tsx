'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { PostLikers } from '@life-portal/shared-types';
import { api } from '../lib/api';
import { Avatar } from './avatar';
import { VerifiedMark } from './follow';
import { PageMark } from './identity-switcher';
import { ErrorNote, Modal, Spinner } from './ui';

/**
 * LP-40: who liked a post. The count is every like; the list holds those this viewer may see
 * (all of them on your own post; otherwise you, your friends, pages and people who can be found),
 * and says how many more there are without naming them.
 */
export function PostLikersSheet({ postId, open, onClose }: { postId: string; open: boolean; onClose: () => void }) {
  const [pages, setPages] = useState<PostLikers[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const load = (before?: string) => {
    setLoading(true);
    setError(null);
    api
      .get<PostLikers>(`/posts/${postId}/likes${before ? `?before=${before}` : ''}`)
      .then((page) => setPages((all) => (before ? [...all, page] : [page])))
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'The likes could not be loaded.'))
      .finally(() => setLoading(false));
  };
  useEffect(() => {
    if (open) load();
    else setPages([]);
    // Loaded each time it opens: likes change.
  }, [open, postId]);
  const people = pages.flatMap((page) => page.people);
  const hidden = pages.reduce((sum, page) => sum + page.hidden, 0);
  const last = pages.at(-1);
  const total = pages[0]?.total ?? 0;
  return (
    <Modal open={open} onClose={onClose} title={total ? `${total.toLocaleString()} ${total === 1 ? 'like' : 'likes'}` : 'Likes'}>
      {error && <ErrorNote message={error} />}
      {!pages.length && loading && <Spinner />}
      <ul className="divide-y divide-border/60">
        {people.map((person) => (
          <li key={person.userId}>
            <Link href={`/people/${person.userId}`} className="press flex items-center gap-3 py-2.5" onClick={onClose}>
              <Avatar name={person.displayName} url={person.avatarUrl} size={40} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center text-sm font-semibold">
                  <span className="truncate">{person.displayName}</span>
                  {person.verified && <VerifiedMark className="ml-1 shrink-0" />}
                  {person.isPage && <PageMark className="ml-1.5 shrink-0" />}
                </span>
                <span className="block truncate text-xs text-ink-muted">
                  @{person.username}
                  {person.friend && <span className="text-ink-faint"> · Friend</span>}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {last?.nextCursor && (
        <button type="button" className="btn-ghost mt-2 w-full" disabled={loading} onClick={() => load(last.nextCursor)}>
          {loading ? 'Loading…' : 'More'}
        </button>
      )}
      {!last?.nextCursor && hidden > 0 && (
        <p className="mt-3 text-xs text-ink-faint">
          {people.length ? `And ${hidden.toLocaleString()} more` : `${hidden.toLocaleString()} ${hidden === 1 ? 'person' : 'people'}`} you can’t see here: their profile isn’t open to you.
        </p>
      )}
    </Modal>
  );
}
