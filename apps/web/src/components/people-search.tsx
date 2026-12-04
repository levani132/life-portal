'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { PeoplePage, SocialPerson } from '@life-portal/shared-types';
import { useSocialApi } from './social';
import { ExploreGrid } from './explore';
import { VerifiedMark } from './follow';
import { PageMark } from './identity-switcher';
import { Avatar } from './avatar';
import { OwnWallpaper } from './portal-wallpaper';
import { ErrorNote, Input, Spinner } from './ui';

/**
 * The Search tab (LP-38): a search bar, and under it Explore (public posts as a grid) until
 * something is typed; then people and pages as plain rows, like Instagram's: a photo, the name and
 * @username. What you can do with someone (befriend, follow, message) is on their profile.
 */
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
        aria-label="Search people and pages"
        maxLength={80}
        placeholder="Search"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <div className="-mx-4 mt-3 sm:mx-0">
        {query.length < 2 ? (
          <div className="px-1.5 sm:px-0">
            <ExploreGrid />
          </div>
        ) : result.error ? (
          <div className="px-4 sm:px-0">
            <ErrorNote message={(result.error as Error).message} />
          </div>
        ) : result.isLoading ? (
          <Spinner label="Searching…" />
        ) : (
          <>
            {/* One card behind the rows, like every other list over a wallpaper. */}
            <ul className="card mx-3 divide-y divide-border/60 overflow-hidden p-0 sm:mx-0">
              {result.data?.people.map((person) => (
                <li key={person.userId}>
                  <PersonRow person={person} />
                </li>
              ))}
            </ul>
            {result.data?.people.length === 0 && (
              <p className="card mx-3 p-4 text-sm text-ink-muted sm:mx-0">
                No one found. A friend may need to turn on “Let people find me” in their profile.
              </p>
            )}
            <div className="flex justify-between px-4 pt-2 sm:px-0">
              {skip > 0 && (
                <button className="btn-ghost" onClick={() => setSkip(Math.max(0, skip - 20))}>
                  Previous
                </button>
              )}
              {result.data?.hasMore && (
                <button className="btn-ghost ml-auto" onClick={() => setSkip(result.data!.nextSkip)}>
                  More
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** One result: photo, name with its marks, and @username (and "Friend" or "Following"). */
function PersonRow({ person }: { person: SocialPerson }) {
  const note =
    person.relationship === 'friends' ? 'Friend' : person.following ? 'Following' : person.relationship === 'incoming' ? 'Wants to be friends' : '';
  const body = (
    <>
      <Avatar name={person.displayName} url={person.avatarUrl} size={48} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center text-sm font-semibold">
          <span className="truncate">{person.displayName}</span>
          {person.verified && <VerifiedMark className="ml-1 shrink-0" />}
          {person.isPage && <PageMark className="ml-1.5 shrink-0" />}
        </span>
        <span className="block truncate text-sm text-ink-muted">
          @{person.username}
          {note && <span className="text-ink-faint"> · {note}</span>}
        </span>
      </span>
    </>
  );
  if (person.relationship === 'blocked')
    return <div className="flex items-center gap-3 px-3 py-2.5 opacity-60">{body}</div>;
  return (
    <Link href={`/people/${person.userId}`} className="press flex items-center gap-3 px-3 py-2.5 hover:bg-ink/5">
      {body}
    </Link>
  );
}
