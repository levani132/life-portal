'use client';
import clsx from 'clsx';
import { REPORT_REASON_LABELS, type KnownImageMatchView, type ModerationCheck, type ModerationItem, type SuspendedAccount, type ModerationQueue, type PortalState } from '@life-portal/shared-types';
import Link from 'next/link';
import { useState } from 'react';
import { AppShell, PageHeader } from '../../../components/app-shell';
import { PostMediaCarousel } from '../../../components/post-media';
import { Chip, ErrorNote, Spinner } from '../../../components/ui';
import { api } from '../../../lib/api';
import { useAction, useApi } from '../../../lib/hooks';

export default function ReportsPage() {
  return (
    <AppShell>
      <Review />
    </AppShell>
  );
}

const HELD: Record<NonNullable<ModerationItem['held']>, string> = {
  check: 'Hidden: the photo check flagged it',
  reports: 'Hidden: reported',
  checking: 'Hidden: the photo check has not finished',
  match: 'Hidden for good: matched known abuse material',
};

const WHERE: Record<KnownImageMatchView['where'], string> = { post: 'A post’s photo', profilePhoto: 'A profile photo', wallpaper: 'A wallpaper', message: 'A photo sent in a chat' };
const AUDIENCE: Record<ModerationItem['audience'], string> = { public: 'Public', friends: 'Friends', private: 'Private' };

/** The review queue (spec 039): what the automatic check or people flagged, with the post itself. */
function Review() {
  const portal = useApi<PortalState>('/portal');
  const allowed =
    portal.data?.cohort === 'developer' &&
    portal.data.access.foodPosts &&
    portal.data.access.social &&
    portal.data.access.nutrition;
  const queue = useApi<ModerationQueue>(allowed ? '/posts/moderation' : null);
  const checks = useApi<ModerationCheck[]>(allowed ? '/posts/moderation/checks' : null);
  const suspended = useApi<SuspendedAccount[]>(allowed ? '/auth/accounts/suspended' : null);
  // Authors of posts removed during this visit, so their account can still be suspended.
  const [removed, setRemoved] = useState<ModerationItem['author'][]>([]);
  const action = useAction();
  if (!portal.data) return <Spinner />;
  if (!allowed) return <ErrorNote message="The review queue is available to the developer." />;

  const act = (fn: () => Promise<unknown>, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    void action.run(
      async () => {
        await fn();
        await Promise.all([queue.mutate(), suspended.mutate()]);
      },
      { revalidate: false },
    );
  };

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        title="Review queue"
        subtitle="Posts people reported or the photo check flagged. A hidden post is seen only by its author until you decide."
      />
      {queue.data && !queue.data.imageCheck && (
        <p className="card mb-4 p-4 text-sm text-warning">
          Photos are not being checked automatically on this server: the check has no key yet. Reports still work.
        </p>
      )}
      {queue.data && !queue.data.knownImageCheck && (
        <p className="card mb-4 p-4 text-sm text-ink-muted">
          Photos are not yet matched against known child abuse material (PhotoDNA needs its key and SDK on the server).
        </p>
      )}
      {action.error && <ErrorNote message={action.error} />}
      {/* LP-262: matches first. Never a photo: Microsoft's details and where, for the report. */}
      {queue.data && queue.data.matches.length > 0 && (
        <section className="mb-6 space-y-3" aria-label="Known abuse material">
          <h2 className="text-sm font-semibold text-danger">Matched known child abuse material: report today</h2>
          <p className="text-xs text-ink-muted">
            Each is hidden from everyone and its account suspended; nothing was deleted, because it is the evidence. Follow
            docs/runbooks/csam-reporting.md: report to NCMEC and the police with these details, write the references in your
            private note, then mark it reported here. Do not open, download or keep the photo.
          </p>
          {queue.data.matches.map((match) => {
            // Microsoft's own harmless test image ("Test" source): proof the check works, nothing to report.
            const test = match.matches.length > 0 && match.matches.every((detail) => detail.source === 'Test');
            return (
            <article key={match.id} className={clsx('card p-4 text-sm', test ? 'border-border' : 'border-danger-solid/40')}>
              <p className="font-semibold">{WHERE[match.where]}</p>
              {test && <p className="mt-1 text-xs text-ink-muted">Microsoft’s test image: the check works. Nothing to report.</p>}
              <p className="mt-1">
                <Link href={`/people/${match.account.id}`} className="font-semibold hover:text-accent-hover">
                  {match.account.displayName}
                </Link>
                {match.account.username && <span className="text-ink-faint"> @{match.account.username}</span>}
                <span className="text-ink-faint"> · account {match.account.id}</span>
                {match.account.suspended && <span className="ml-2 text-danger">Suspended</span>}
              </p>
              <p className="mt-1 text-xs text-ink-muted">
                Found {new Date(match.foundAt).toLocaleString()}
                {match.postId ? ` · post ${match.postId}` : ''}
                {match.conversationId ? ` · chat ${match.conversationId}` : ''}
              </p>
              <ul className="mt-2 space-y-0.5 break-all text-xs text-ink-muted">
                {match.matches.map((detail, index) => (
                  <li key={index}>
                    {detail.source}
                    {detail.violations.length ? ` · ${detail.violations.join(', ')}` : ''}
                    {detail.matchId ? ` · match ${detail.matchId}` : ''}
                    {detail.distance !== undefined ? ` · distance ${detail.distance}` : ''}
                    {detail.trackingId ? ` · tracking ${detail.trackingId}` : ''}
                  </li>
                ))}
              </ul>
              <button
                className="btn-ghost mt-3"
                disabled={action.pending}
                onClick={() =>
                  act(
                    () => api.post(`/posts/moderation/matches/${match.id}/reported`),
                    test
                      ? 'Clear this test match from the queue?'
                      : 'Have you reported this to NCMEC and the police yourself? This only records that you did: the app sends nothing to anyone.',
                  )
                }
              >
                {test ? 'Clear test' : 'Mark reported'}
              </button>
              {!test && <p className="mt-2 text-xs text-ink-faint">Mark reported only records that you filed the reports; nothing is sent by the app.</p>}
            </article>
            );
          })}
        </section>
      )}
      {queue.error ? (
        <ErrorNote message={(queue.error as Error).message} />
      ) : !queue.data ? (
        <Spinner />
      ) : queue.data.items.length === 0 ? (
        <p className="text-sm text-ink-muted">Nothing is waiting.</p>
      ) : (
        <div className="space-y-4">
          {queue.data.items.map((item) => (
            <article className="card p-4" key={item.postId}>
              <div className="flex flex-wrap items-center gap-2">
                {item.held && <Chip tone="bad">{HELD[item.held]}</Chip>}
                {item.reportCount > 0 && (
                  <Chip tone="warn">
                    {item.reportCount} {item.reportCount === 1 ? 'report' : 'reports'}
                  </Chip>
                )}
                <Chip>{item.linkOnly ? 'Link only' : AUDIENCE[item.audience]}</Chip>
              </div>
              <p className="mt-3 text-sm">
                <Link href={`/people/${item.author.id}`} className="font-semibold hover:text-accent-hover">
                  {item.author.displayName}
                </Link>
                {item.author.username && <span className="text-ink-faint"> @{item.author.username}</span>}
                <span className="text-ink-faint"> · {new Date(item.createdAt).toLocaleString()}</span>
                {item.author.suspended && <span className="ml-2 text-danger">Suspended</span>}
              </p>
              {item.title && <h2 className="mt-2 break-words font-semibold">{item.title}</h2>}
              {item.caption && <p className="mt-1 whitespace-pre-wrap break-words text-sm text-ink-muted">{item.caption}</p>}
              {item.attachment && <p className="mt-1 text-xs text-ink-faint">Attached: {item.attachment}</p>}
              {item.media.length > 0 && (
                <div className="mt-3">
                  <PostMediaCarousel media={item.media} />
                </div>
              )}
              {(item.reports.length > 0 || item.checkCategories) && (
                <ul className="mt-3 space-y-0.5 text-xs text-ink-muted">
                  {item.checkCategories && <li>Photo check: {item.checkCategories.join(', ')}</li>}
                  {item.reports.map((report) => (
                    <li key={report.reason}>
                      {REPORT_REASON_LABELS[report.reason]}
                      {report.count > 1 ? ` × ${report.count}` : ''}
                    </li>
                  ))}
                </ul>
              )}
              {item.held === 'match' && (
                <p className="mt-3 text-xs text-danger">
                  Its photos are never shown. Leave it held for 90 days after the report (they are the evidence), then remove it.
                </p>
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                {item.held !== 'match' && (
                  <button
                    className="btn-ghost"
                    disabled={action.pending}
                    onClick={() => act(() => api.post(`/posts/moderation/${item.postId}/keep`))}
                  >
                    Keep the post
                  </button>
                )}
                <button
                  className="btn-danger"
                  disabled={action.pending}
                  onClick={() =>
                    act(async () => {
                      await api.delete(`/posts/moderation/${item.postId}`);
                      setRemoved((before) => (before.some((author) => author.id === item.author.id) ? before : [...before, item.author]));
                    }, 'Remove this post for good? Its text and photos are erased.')
                  }
                >
                  Remove the post
                </button>
                {item.held === 'match' ? null : item.author.suspended ? (
                  <button
                    className="btn-ghost"
                    disabled={action.pending}
                    onClick={() => act(() => api.post(`/auth/accounts/${item.author.id}/unsuspend`))}
                  >
                    Restore the account
                  </button>
                ) : (
                  <button
                    className="btn-ghost text-danger"
                    disabled={action.pending}
                    onClick={() =>
                      act(
                        () => api.post(`/auth/accounts/${item.author.id}/suspend`, { reason: `Post ${item.postId}` }),
                        `Suspend ${item.author.displayName}? They are signed out everywhere, cannot sign in, and nothing they posted is shown.`,
                      )
                    }
                  >
                    Suspend the account
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
      {removed.length > 0 && (
        <section className="mt-10">
          <h2 className="text-sm font-semibold">Removed just now</h2>
          <p className="mt-1 text-xs text-ink-faint">The people whose posts you removed on this visit.</p>
          <ul className="card mt-3 divide-y divide-border text-sm">
            {removed.map((author) => {
              const isSuspended = suspended.data?.some((account) => account.id === author.id) ?? author.suspended;
              return (
                <li key={author.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                  <Link href={`/people/${author.id}`} className="font-medium hover:text-accent-hover">
                    {author.displayName}
                  </Link>
                  {isSuspended ? (
                    <span className="text-xs text-danger">Suspended</span>
                  ) : (
                    <button
                      className="btn-ghost text-danger"
                      disabled={action.pending}
                      onClick={() =>
                        act(
                          () => api.post(`/auth/accounts/${author.id}/suspend`, { reason: 'A removed post' }),
                          `Suspend ${author.displayName}? They are signed out everywhere, cannot sign in, and nothing they posted is shown.`,
                        )
                      }
                    >
                      Suspend the account
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {suspended.data && suspended.data.length > 0 && (
        <section className="mt-10">
          <h2 className="text-sm font-semibold">Suspended accounts</h2>
          <p className="mt-1 text-xs text-ink-faint">Signed out, unable to sign in, and nothing they posted is shown. Nothing is deleted.</p>
          <ul className="card mt-3 divide-y divide-border text-sm">
            {suspended.data.map((account) => (
              <li key={account.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <div>
                  <p className="font-medium">{account.name}</p>
                  <p className="text-xs text-ink-faint">
                    Since {new Date(account.suspendedAt).toLocaleDateString()}
                    {account.reason ? ` · ${account.reason}` : ''}
                  </p>
                </div>
                <button
                  className="btn-ghost"
                  disabled={action.pending}
                  onClick={() => act(() => api.post(`/auth/accounts/${account.id}/unsuspend`))}
                >
                  Restore
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {checks.data && checks.data.length > 0 && (
        <section className="mt-10">
          <h2 className="text-sm font-semibold">Latest photo checks</h2>
          <p className="mt-1 text-xs text-ink-faint">
            What the automatic check scored, from 0 to 1. Numbers only: no post and no person.
          </p>
          <ul className="card mt-3 divide-y divide-border text-xs">
            {checks.data.map((check, index) => (
              <li key={`${check.checkedAt}-${index}`} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-2.5">
                <span className={check.result === 'flagged' ? 'font-semibold text-danger' : 'font-semibold text-success'}>
                  {check.result === 'flagged' ? 'Held' : 'Passed'}
                </span>
                <span className="text-ink-faint">
                  {new Date(check.checkedAt).toLocaleString()}
                  {check.mine ? ' · yours' : ''}
                </span>
                <span className="text-ink-muted">
                  {check.scores.length
                    ? check.scores.map((entry) => `${entry.category} ${entry.score.toFixed(3)}`).join(' · ')
                    : 'no scores recorded'}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
