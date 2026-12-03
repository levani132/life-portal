'use client';
import { useEffect, useState } from 'react';
import type { PeoplePage } from '@life-portal/shared-types';
import { PersonCard, useSocialApi } from './social';
import { SuggestedPages } from './follow';
import { OwnWallpaper } from './portal-wallpaper';
import { ErrorNote, Input, Spinner } from './ui';
export function PeopleSearch() {
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [skip, setSkip] = useState(0);
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(text.trim());
      setSkip(0);
    }, 350);
    return () => clearTimeout(timer);
  }, [text]);
  const result = useSocialApi<PeoplePage>(
    query.length >= 2
      ? `/social/search?q=${encodeURIComponent(query)}&skip=${skip}`
      : null,
  );
  return (
    <div className="mx-auto max-w-3xl">
      {/* Your wallpaper, behind every tab (owner, 2026-12-02); see `OwnWallpaper`. */}
      <OwnWallpaper enabled />
      <Input
        type="search"
        aria-label="Search people"
        maxLength={80}
        placeholder="Name or username…"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <div className="mt-5 space-y-4">
        {query.length < 2 ? (
          // Before anything is typed: pages to follow, for good (spec 045).
          <SuggestedPages always />
        ) : result.error ? (
          <ErrorNote message={(result.error as Error).message} />
        ) : result.isLoading ? (
          <Spinner label="Finding people…" />
        ) : (
          <>
            {result.data?.people.map((person) => (
              <PersonCard key={person.userId} person={person} />
            ))}
            {result.data?.people.length === 0 && (
              <p className="card p-6 text-sm text-ink-muted">
                No people found. Your friend may need to enable “Let people find
                me” in their profile.
              </p>
            )}
            <div className="flex justify-between">
              {skip > 0 && (
                <button
                  className="btn-ghost"
                  onClick={() => setSkip(Math.max(0, skip - 20))}
                >
                  Previous
                </button>
              )}
              {result.data?.hasMore && (
                <button
                  className="btn-ghost ml-auto"
                  onClick={() => setSkip(result.data!.nextSkip)}
                >
                  Next
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
