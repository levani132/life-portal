'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState, type ReactNode } from 'react';
import {
  TRYBE_UNAVAILABLE_TEXT,
  type CreatorBonusTotals,
  type CreatorMoney,
  type CreatorRetention,
  type CreatorStatsDetail,
  type CreatorStatsList,
  type CreatorStatsRow,
  type CreatorTrybeCredit,
  type PortalState,
} from '@life-portal/shared-types';
import { AppShell, PageHeader } from '../../../../components/app-shell';
import { EmptyState, ErrorNote, Spinner } from '../../../../components/ui';
import { useApi } from '../../../../lib/hooks';
import { todayLocal } from '../../../../lib/local-day';
import { CreatorVideoSummary } from '../../../../components/creator-video';
import { CreatorVideoViewer } from '../../../../components/creator-video-viewer';
import { creatorShareUrl } from '@life-portal/shared-types';

/**
 * LP-332: Menu → Creators → Performance, developer only. One row per creator (named by Trybe) with
 * their videos' totals from link visit to money, their bonuses and what Trybe credited; a creator
 * opens to each video's own funnel. Counts and totals only: no account is ever listed.
 */
export default function CreatorPerformancePage() {
  return (
    <AppShell>
      <Suspense>
        <Performance />
      </Suspense>
    </AppShell>
  );
}

function money(cents: number, currency: string): string {
  try {
    const format = new Intl.NumberFormat(undefined, { style: 'currency', currency });
    const digits = format.resolvedOptions().maximumFractionDigits ?? 2;
    return format.format(cents / 10 ** digits);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`;
  }
}
const moneyList = (list: CreatorMoney[]) => (list.length ? list.map((item) => money(item.cents, item.currency)).join(' + ') : '–');
/** For sorting only: every currency's minor units added up. */
const moneySort = (list: CreatorMoney[]) => list.reduce((sum, item) => sum + item.cents, 0);
const share = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : '–');
const retention = (value: CreatorRetention) => (value.eligible > 0 ? `${share(value.retained, value.eligible)} of ${value.eligible}` : '–');
const count = (value: number) => value.toLocaleString();
const shortDate = (value: string) => new Date(`${value.slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const credited = (trybe: CreatorTrybeCredit) => (trybe.unavailable ? '–' : money(trybe.earningsCents ?? 0, 'USD'));

function Performance() {
  const portal = useApi<PortalState>('/portal');
  const creatorId = useSearchParams().get('creator');
  if (!portal.data) return <Spinner />;
  if (portal.data.cohort !== 'developer') return <ErrorNote message="Creators are for the developer." />;
  return creatorId ? <CreatorPage creatorId={creatorId} /> : <CreatorList />;
}

// ---- the list -------------------------------------------------------------------------------

type SortKey = 'name' | 'submissions' | 'visits' | 'signups' | 'trials' | 'paying' | 'revenue' | 'owed' | 'sent' | 'trybe';

const COLUMNS: { key: SortKey; label: string; value: (row: CreatorStatsRow) => number | string; show: (row: CreatorStatsRow) => ReactNode }[] = [
  { key: 'submissions', label: 'Videos', value: (row) => row.submissions, show: (row) => count(row.submissions) },
  { key: 'visits', label: 'Link visits', value: (row) => row.funnel.visits, show: (row) => count(row.funnel.visits) },
  { key: 'signups', label: 'Sign-ups', value: (row) => row.funnel.signups, show: (row) => count(row.funnel.signups) },
  { key: 'trials', label: 'Trials', value: (row) => row.funnel.trials, show: (row) => count(row.funnel.trials) },
  { key: 'paying', label: 'Paying', value: (row) => row.funnel.paying, show: (row) => count(row.funnel.paying) },
  { key: 'revenue', label: 'Revenue', value: (row) => moneySort(row.funnel.revenue), show: (row) => moneyList(row.funnel.revenue) },
  { key: 'owed', label: 'Bonus owed', value: (row) => moneySort(row.bonus.owed) + moneySort(row.bonus.waiting), show: (row) => <Owed bonus={row.bonus} /> },
  { key: 'sent', label: 'Bonus sent', value: (row) => moneySort(row.bonus.sent), show: (row) => moneyList(row.bonus.sent) },
  { key: 'trybe', label: 'Trybe credited', value: (row) => row.trybe.earningsCents ?? -1, show: (row) => credited(row.trybe) },
];

function Owed({ bonus }: { bonus: CreatorBonusTotals }) {
  return (
    <>
      {moneyList(bonus.owed)}
      {bonus.waiting.length > 0 && <span className="block text-xs text-ink-faint">+ {moneyList(bonus.waiting)} waiting</span>}
    </>
  );
}

function CreatorList() {
  const list = useApi<CreatorStatsList>(`/creators/admin/performance?today=${todayLocal()}`, { revalidateOnFocus: true });
  const [sort, setSort] = useState<{ key: SortKey; down: boolean }>({ key: 'signups', down: true });
  const data = list.data;
  const rows = [...(data?.creators ?? [])].sort((a, b) => {
    const column = COLUMNS.find((item) => item.key === sort.key);
    const left = column ? column.value(a) : a.name.toLowerCase();
    const right = column ? column.value(b) : b.name.toLowerCase();
    const order = left < right ? -1 : left > right ? 1 : a.name.localeCompare(b.name);
    return sort.down ? -order : order;
  });
  const sortBy = (key: SortKey) => setSort((now) => ({ key, down: now.key === key ? !now.down : key !== 'name' }));
  return (
    <div className="mx-auto max-w-3xl wide:max-w-6xl">
      <PageHeader title="Creator performance" />
      <p className="mb-4 text-sm text-ink-muted">
        Each creator&rsquo;s videos from link visit to money. Counts only, never who. Revenue is the reported Plus payments less refunds, in each currency. Trybe credited is
        Trybe&rsquo;s own figure since they joined (at most a year).
      </p>
      {list.error && <ErrorNote message="The figures could not be loaded." />}
      {data?.codesUnavailable && <p className="mb-3 text-sm text-warning">Trybe&rsquo;s submissions could not be read, so no video can be named: {TRYBE_UNAVAILABLE_TEXT[data.codesUnavailable]}</p>}
      {data?.codesPartial && <p className="mb-3 text-sm text-warning">Not every page of Trybe&rsquo;s submissions could be read: some videos are missing.</p>}
      {!data ? (
        !list.error && <Spinner label="Counting…" />
      ) : !rows.length ? (
        <EmptyState message="No creators on Trybe yet." />
      ) : (
        <div className="card overflow-x-auto" data-no-tab-swipe>
          <table className="w-full min-w-[56rem] text-left text-sm">
            <thead className="border-b border-border text-xs text-ink-muted">
              <tr>
                <SortHeader label="Creator" active={sort.key === 'name'} down={sort.down} onSort={() => sortBy('name')} />
                {COLUMNS.map((column) => (
                  <SortHeader key={column.key} label={column.label} numeric active={sort.key === column.key} down={sort.down} onSort={() => sortBy(column.key)} />
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((row) => (
                <tr key={row.creatorId}>
                  <td className="px-3 py-2">
                    <Link href={`/settings/creators/performance?creator=${encodeURIComponent(row.creatorId)}`} className="font-medium text-accent hover:underline">
                      {row.name}
                    </Link>
                    {row.bio && (
                      // LP-355: what came through their bio link, part of the row's counts.
                      <span className="block text-xs text-ink-faint">
                        bio link: {count(row.bio.visits)} visits · {count(row.bio.signups)} sign-ups · {count(row.bio.paying)} paying
                      </span>
                    )}
                  </td>
                  {COLUMNS.map((column) => (
                    <td key={column.key} className="tabular whitespace-nowrap px-3 py-2 text-right">
                      {column.show(row)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data?.unknown && (
        <p className="mt-3 text-xs text-ink-faint">
          {data.unknown.codes} link code{data.unknown.codes === 1 ? '' : 's'} Trybe does not name: {count(data.unknown.funnel.visits)} visits, {count(data.unknown.funnel.signups)} sign-ups,{' '}
          {count(data.unknown.funnel.paying)} paying.
        </p>
      )}
    </div>
  );
}

function SortHeader({ label, active, down, numeric, onSort }: { label: string; active: boolean; down: boolean; numeric?: boolean; onSort: () => void }) {
  return (
    <th scope="col" aria-sort={active ? (down ? 'descending' : 'ascending') : 'none'} className={`px-3 py-2 font-medium ${numeric ? 'text-right' : ''}`}>
      <button type="button" onClick={onSort} className={`whitespace-nowrap ${active ? 'text-ink' : ''}`}>
        {label}
        {active ? (down ? ' ↓' : ' ↑') : ''}
      </button>
    </th>
  );
}

// ---- one creator ----------------------------------------------------------------------------

function CreatorPage({ creatorId }: { creatorId: string }) {
  const detail = useApi<CreatorStatsDetail>(`/creators/admin/performance/${encodeURIComponent(creatorId)}?today=${todayLocal()}`, { revalidateOnFocus: true });
  const data = detail.data;
  // LP-358: the viewer, with the developer's own figures for each video.
  const [viewing, setViewing] = useState<number | null>(null);
  if (detail.error) return <ErrorNote message="This creator could not be loaded." />;
  if (!data) return <Spinner label="Counting…" />;
  const { funnel } = data;
  const viewerVideos = data.submissions.map((item) => ({
    ...item,
    key: item.code,
    shareUrl: creatorShareUrl(item.code),
    counts: { visits: item.funnel.visits, signups: item.funnel.signups, trials: item.funnel.trials, paying: item.funnel.paying },
    mediaPath: `/creators/admin/performance/${encodeURIComponent(data.creator.id)}/videos/${encodeURIComponent(item.code)}/media`,
    extra: { revenue: item.funnel.revenue, month2: item.funnel.month2, month3: item.funnel.month3, ...(item.views !== undefined ? { views: item.views } : {}) },
  }));
  return (
    <div className="mx-auto max-w-3xl space-y-6 wide:max-w-6xl">
      {viewing !== null && <CreatorVideoViewer videos={viewerVideos} start={viewing} onClose={() => setViewing(null)} />}
      <PageHeader title={data.creator.name} />
      <p className="-mt-4 break-all text-xs text-ink-faint">
        {data.creator.id}
        {data.creator.joinedAt ? ` · on Trybe since ${shortDate(data.creator.joinedAt)}` : ''}
      </p>

      <section aria-labelledby="totals-title" className="space-y-2">
        <h2 id="totals-title" className="text-lg font-semibold tracking-tight">
          Totals
        </h2>
        <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
          <Stat label="Link visits" value={count(funnel.visits)} />
          <Stat label="Sign-ups" value={count(funnel.signups)} note={`${share(funnel.signups, funnel.visits)} of visits`} />
          <Stat label="Trials" value={count(funnel.trials)} note={`${share(funnel.trials, funnel.signups)} of sign-ups`} />
          <Stat label="Paying" value={count(funnel.paying)} note={`${share(funnel.paying, funnel.signups)} of sign-ups`} />
          <Stat label="Revenue" value={moneyList(funnel.revenue)} />
          <Stat label="Still paying, month 2" value={retention(funnel.month2)} />
          <Stat label="Still paying, month 3" value={retention(funnel.month3)} />
          <Stat label="Trybe credited" value={credited(data.trybe)} note={trybeNote(data.trybe)} />
        </dl>
      </section>

      <section aria-labelledby="bonus-title" className="space-y-2">
        <h2 id="bonus-title" className="text-lg font-semibold tracking-tight">
          Bonuses
        </h2>
        <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
          <Stat label="Owed now" value={moneyList(data.bonus.owed)} />
          <Stat label="Not 14 days old yet" value={moneyList(data.bonus.waiting)} />
          <Stat label="Sent" value={moneyList(data.bonus.sent)} />
        </dl>
        {data.history.length > 0 ? (
          <ul className="card divide-y divide-border">
            {data.history.map((item) => (
              <li key={item.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-4 py-2 text-sm">
                <span className="tabular font-medium">{money(item.amountCents, item.currency)}</span>
                <span className="tabular text-ink-muted">
                  {item.payments} payment{item.payments === 1 ? '' : 's'} · {shortDate(item.sentAt)}
                  {item.heldWhy ? ' · sent after a check' : ''}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-muted">No bonus sent yet.</p>
        )}
      </section>

      <section aria-labelledby="videos-title" className="space-y-2">
        <h2 id="videos-title" className="text-lg font-semibold tracking-tight">
          Videos
        </h2>
        {data.codesPartial && <p className="text-sm text-warning">Not every page of Trybe&rsquo;s submissions could be read: some videos are missing.</p>}
        {!data.submissions.length ? (
          <EmptyState message="Trybe lists no videos of theirs." />
        ) : (
          <div className="card overflow-x-auto" data-no-tab-swipe>
            <table className="w-full min-w-[60rem] text-left text-sm">
              <thead className="border-b border-border text-xs text-ink-muted">
                <tr>
                  {['Video', 'Views', 'Link visits', 'Sign-ups', 'Trials', 'Paying', 'Revenue', 'Month 2', 'Month 3'].map((label, index) => (
                    <th key={label} scope="col" className={`whitespace-nowrap px-3 py-2 font-medium ${index ? 'text-right' : ''}`}>
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(data.bio || data.bioName) && (
                  // LP-355: the bio link, `lifeportal.one/c/<name>`: part of the videos' counts below, shown apart.
                  <tr className="bg-ink/5">
                    <td className="w-72 px-3 py-2">
                      <span className="block text-sm font-medium">Bio link</span>
                      <span className="block truncate font-mono text-xs text-ink-faint">{data.bioName ? `lifeportal.one/c/${data.bioName}` : 'no name yet'}</span>
                    </td>
                    <td className="px-3 py-2" />
                    <Cell value={count(data.bio?.visits ?? 0)} />
                    <Cell value={count(data.bio?.signups ?? 0)} note={data.bio ? share(data.bio.signups, data.bio.visits) : undefined} />
                    <Cell value={count(data.bio?.trials ?? 0)} note={data.bio ? share(data.bio.trials, data.bio.signups) : undefined} />
                    <Cell value={count(data.bio?.paying ?? 0)} note={data.bio ? share(data.bio.paying, data.bio.signups) : undefined} />
                    <Cell value={data.bio ? moneyList(data.bio.revenue) : moneyList([])} />
                    <Cell value={data.bio ? retention(data.bio.month2) : retention({ eligible: 0, retained: 0 })} />
                    <Cell value={data.bio ? retention(data.bio.month3) : retention({ eligible: 0, retained: 0 })} />
                  </tr>
                )}
                {data.submissions.map((item, index) => (
                  <tr key={item.code}>
                    <td className="w-72 px-3 py-2">
                      <CreatorVideoSummary video={item} size="sm" onOpen={() => setViewing(index)}>
                        {item.videoUrl && (
                          <a href={item.videoUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-accent hover:underline">
                            Watch
                          </a>
                        )}
                      </CreatorVideoSummary>
                    </td>
                    <td className="tabular whitespace-nowrap px-3 py-2 text-right">{item.views !== undefined ? count(item.views) : <span className="text-ink-faint">not available</span>}</td>
                    <Cell value={count(item.funnel.visits)} />
                    <Cell value={count(item.funnel.signups)} note={share(item.funnel.signups, item.funnel.visits)} />
                    <Cell value={count(item.funnel.trials)} note={share(item.funnel.trials, item.funnel.signups)} />
                    <Cell value={count(item.funnel.paying)} note={share(item.funnel.paying, item.funnel.signups)} />
                    <Cell value={moneyList(item.funnel.revenue)} />
                    <Cell value={retention(item.funnel.month2)} />
                    <Cell value={retention(item.funnel.month3)} />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-xs text-ink-faint">
          Under each count, the step&rsquo;s conversion: sign-ups of link visits, trials and paying of sign-ups. Month 2 and 3: of the paying customers whose renewal was due,
          the share who paid it (a yearly plan counts as paying). Views come from Trybe when it gives them. The bio link&rsquo;s visits and
          sign-ups are also counted on the video it led to.
        </p>
      </section>
    </div>
  );
}

function trybeNote(trybe: CreatorTrybeCredit): string | undefined {
  if (trybe.unavailable) return TRYBE_UNAVAILABLE_TEXT[trybe.unavailable];
  if (!trybe.start || !trybe.end) return undefined;
  return `${trybe.trybeConversions ?? 0} payment${trybe.trybeConversions === 1 ? '' : 's'}, ${money(trybe.trybeGmvCents ?? 0, 'USD')} in sales, ${shortDate(trybe.start)} – ${shortDate(trybe.end)}`;
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-lg bg-ink/5 px-3 py-2">
      <dt className="text-[11px] text-ink-faint">{label}</dt>
      <dd className="tabular font-semibold">{value}</dd>
      {note && <dd className="text-[11px] text-ink-faint">{note}</dd>}
    </div>
  );
}

function Cell({ value, note }: { value: string; note?: string }) {
  return (
    <td className="tabular whitespace-nowrap px-3 py-2 text-right">
      {value}
      {note && <span className="block text-[11px] text-ink-faint">{note}</span>}
    </td>
  );
}

