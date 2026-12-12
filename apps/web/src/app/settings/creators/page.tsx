'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import {
  CREATOR_REASON_MAX,
  TRYBE_UNAVAILABLE_TEXT,
  type CreatorLinkReason,
  type CreatorPerformance,
  type CreatorReview,
  type CreatorStatus,
  type PortalState,
  type TrybeCreatorList,
  type TrybeFigures,
} from '@life-portal/shared-types';
import { AppShell, PageHeader } from '../../../components/app-shell';
import { EmptyState, ErrorNote, Field, Input, Modal, Spinner, Textarea } from '../../../components/ui';
import { api } from '../../../lib/api';
import { useAction, useApi } from '../../../lib/hooks';
import { todayLocal } from '../../../lib/local-day';
import { BonusesSection } from './bonuses';

export default function CreatorsAdminPage() {
  return (
    <AppShell>
      <Creators />
    </AppShell>
  );
}

const STATUS_LABEL: Record<CreatorStatus, string> = { pending: 'Waiting', approved: 'Creator', declined: 'Declined', revoked: 'Revoked' };
const STATUS_TONE: Record<CreatorStatus, string> = {
  pending: 'bg-warning-solid/15 text-warning',
  approved: 'bg-success-solid/15 text-success',
  declined: 'bg-ink/10 text-ink-muted',
  revoked: 'bg-danger-solid/15 text-danger',
};
const FILTERS = [
  ['pending', 'Waiting'],
  ['approved', 'Creators'],
  ['all', 'All'],
] as const;

const longDate = (day: string) => new Date(`${day.slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const dollars = (cents: number) => new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' }).format(cents / 100);

/** LP-349: what matched an automatic (or pasted-code) link. */
const REASON_TEXT: Record<CreatorLinkReason, string> = { name: 'name matches', instagram: 'Instagram matches', tiktok: 'TikTok matches' };

type Dialog = { kind: 'approve' | 'decline' | 'revoke' | 'link'; review: CreatorReview };

/**
 * LP-279 (spec 063): creator applications, developer only. Approve turns on creator Plus (no end
 * date unless one is chosen), Decline and Revoke may say why to the applicant, and an approved
 * creator is linked to their Trybe creator to read Trybe's figures. Money is Trybe's, in dollars.
 */
function Creators() {
  const portal = useApi<PortalState>('/portal');
  const allowed = portal.data?.cohort === 'developer';
  const today = todayLocal();
  const list = useApi<CreatorReview[]>(allowed ? `/creators/admin?today=${today}` : null, { revalidateOnFocus: true });
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>('pending');
  const [dialog, setDialog] = useState<Dialog | null>(null);
  if (!portal.data) return <Spinner />;
  if (!allowed) return <ErrorNote message="Creators are for the developer." />;
  const rows = (list.data ?? []).filter((row) => filter === 'all' || row.status === filter);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Creators"
        actions={
          <Link href="/settings/creators/performance" className="btn-ghost">
            Performance
          </Link>
        }
      />
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Which applications">
        {FILTERS.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
            className={`rounded-full border px-3 py-1.5 text-sm font-medium ${filter === value ? 'border-transparent bg-accent-solid text-on-accent' : 'border-border text-ink-muted'}`}
          >
            {label}
            {value !== 'all' && list.data ? ` · ${list.data.filter((row) => row.status === value).length}` : ''}
          </button>
        ))}
      </div>
      {list.error && <ErrorNote message="The applications could not be loaded." />}
      {!list.data ? (
        <Spinner />
      ) : !rows.length ? (
        <EmptyState message={filter === 'pending' ? 'Nothing waiting. Applications from lifeportal.one/creators land here.' : 'None yet.'} />
      ) : (
        <ul className="space-y-3">
          {rows.map((review) => (
            <ReviewCard key={review.userId} review={review} onAction={(kind) => setDialog({ kind, review })} onUnlinked={() => void list.mutate()} />
          ))}
        </ul>
      )}
      {dialog && <DecisionDialog dialog={dialog} onClose={() => setDialog(null)} onDone={() => void list.mutate()} />}
      <BonusesSection />
    </div>
  );
}

function ReviewCard({ review, onAction, onUnlinked }: { review: CreatorReview; onAction: (kind: Dialog['kind']) => void; onUnlinked: () => void }) {
  const handles = (['instagram', 'tiktok', 'youtube'] as const).flatMap((key) => {
    const handle = review.handles[key];
    return handle ? [[key, handle] as const] : [];
  });
  return (
    <li className="card space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-faint">
        <span className={`rounded-full px-2 py-0.5 font-semibold ${STATUS_TONE[review.status]}`}>{STATUS_LABEL[review.status]}</span>
        <Link href={`/people/${review.userId}`} className="font-medium text-ink-muted hover:underline">
          {review.displayName || 'Someone'}
          {review.username ? ` @${review.username}` : ''}
        </Link>
        <span>· applied {longDate(review.appliedAt)}</span>
        {review.decidedAt && <span>· decided {longDate(review.decidedAt)}</span>}
      </div>
      <div className="min-w-0 space-y-1 text-sm">
        <p className="font-semibold">{review.name}</p>
        <p className="break-words text-ink-muted">
          {handles.map(([network, handle]) => `${network === 'instagram' ? 'Instagram' : network === 'tiktok' ? 'TikTok' : 'YouTube'} @${handle}`).join(' · ')}
        </p>
        <p className="break-words text-ink-muted">On Trybe as {review.trybeName || <span className="text-ink-faint">not given</span>}</p>
        {review.note && <p className="whitespace-pre-wrap break-words">{review.note}</p>}
        {review.reason && <p className="text-xs text-ink-faint">Reason given: {review.reason}</p>}
      </div>
      {review.status === 'approved' && review.plus && (
        <p className="text-sm">
          <span className={review.plus.active ? 'font-medium text-success' : 'font-medium text-warning'}>{review.plus.active ? 'Plus on' : 'Plus ended'}</span>
          <span className="text-ink-muted">
            {review.plus.since ? ` · since ${longDate(review.plus.since)}` : ''}
            {review.plus.until ? ` · until ${longDate(review.plus.until)}` : ' · no end date'}
          </span>
        </p>
      )}
      {(review.status === 'approved' || review.status === 'revoked' || review.trybeCreatorId) && <TrybeSection review={review} onLink={() => onAction('link')} onUnlinked={onUnlinked} />}
      <div className="flex flex-wrap gap-2">
        {review.status === 'pending' && (
          <>
            <button type="button" className="btn-primary" onClick={() => onAction('approve')}>
              Approve
            </button>
            <button type="button" className="btn-ghost" onClick={() => onAction('decline')}>
              Decline
            </button>
          </>
        )}
        {review.status === 'approved' && (
          <button type="button" className="btn-ghost text-danger" onClick={() => onAction('revoke')}>
            Revoke Plus
          </button>
        )}
      </div>
    </li>
  );
}

function TrybeSection({ review, onLink, onUnlinked }: { review: CreatorReview; onLink: () => void; onUnlinked: () => void }) {
  const performance = useApi<CreatorPerformance>(review.trybeCreatorId ? `/creators/admin/${review.userId}/trybe?today=${todayLocal()}` : null);
  const linked = review.trybeCreatorId;
  const self = linked ? review.trybeSelfLink : undefined;
  const unlink = useAction();
  return (
    <div className="space-y-2 rounded-xl border border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 text-sm">
          <span className="font-medium">Trybe</span>{' '}
          <span className="text-ink-muted">{linked ? `· ${performance.data?.creator?.name ?? self?.creatorName ?? 'linked'}` : '· not linked'}</span>
        </p>
        <div className="flex flex-wrap gap-2">
          {linked && (
            <button
              type="button"
              className="btn-ghost text-danger"
              disabled={unlink.pending}
              onClick={() => void unlink.run(() => api.put(`/creators/admin/${review.userId}/trybe`, { trybeCreatorId: null }), { revalidate: false }).then((ok) => ok && onUnlinked())}
            >
              Unlink
            </button>
          )}
          {review.status !== 'pending' && (
            <button type="button" className="btn-ghost" onClick={onLink}>
              {linked ? 'Change' : 'Link to a Trybe creator'}
            </button>
          )}
        </div>
      </div>
      {self && (
        <p className="text-xs text-ink-muted">
          {self.kind === 'auto' ? 'Linked automatically' : `Linked by the creator with code ${self.code ?? ''}`} on {longDate(self.at)}: Trybe creator{' '}
          <span className="font-medium text-ink">{self.creatorName}</span> ·{' '}
          <span className={`rounded-full px-1.5 py-0.5 font-semibold ${self.reason ? 'bg-success-solid/15 text-success' : 'bg-warning-solid/15 text-warning'}`}>
            {self.reason ? REASON_TEXT[self.reason] : 'name differs from the application'}
          </span>
        </p>
      )}
      {unlink.error && <ErrorNote message={unlink.error} />}
      {!linked ? (
        <p className="text-xs text-ink-faint">{TRYBE_UNAVAILABLE_TEXT.not_linked}</p>
      ) : performance.error ? (
        <p className="text-xs text-ink-faint">{TRYBE_UNAVAILABLE_TEXT.error}</p>
      ) : !performance.data ? (
        <Spinner label="Asking Trybe…" />
      ) : (
        <>
          {performance.data.last30 && <Figures title="Last 30 days" figures={performance.data.last30} />}
          {performance.data.sinceJoined && <Figures title={`Since joining Trybe (${longDate(performance.data.sinceJoined.startDate)})`} figures={performance.data.sinceJoined} />}
          {performance.data.unavailable && <p className="text-xs text-ink-faint">Trybe figures unavailable: {TRYBE_UNAVAILABLE_TEXT[performance.data.unavailable]}</p>}
        </>
      )}
    </div>
  );
}

function Figures({ title, figures }: { title: string; figures: TrybeFigures }) {
  const cells: [string, string][] = [
    ['Earnings', dollars(figures.earningsCents)],
    ['Trybe conversions', String(figures.trybeConversions)],
    ['Trybe GMV', dollars(figures.trybeGmvCents)],
    ['New submissions', String(figures.newSubmissions)],
  ];
  return (
    <div>
      <p className="text-xs font-semibold text-ink-muted">{title}</p>
      <dl className="mt-1 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {cells.map(([label, value]) => (
          <div key={label} className="rounded-lg bg-ink/5 px-2 py-1.5">
            <dt className="text-[11px] text-ink-faint">{label}</dt>
            <dd className="tabular text-sm font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-1 text-[11px] text-ink-faint">
        Last submission: {figures.lastSubmissionAt ? longDate(figures.lastSubmissionAt) : 'none'} · earnings include amounts Trybe has not finalised
      </p>
    </div>
  );
}

function DecisionDialog({ dialog, onClose, onDone }: { dialog: Dialog; onClose: () => void; onDone: () => void }) {
  const { kind, review } = dialog;
  const [until, setUntil] = useState('');
  const [reason, setReason] = useState('');
  const [picked, setPicked] = useState<string | null>(review.trybeCreatorId ?? null);
  const action = useAction();
  const trybe = useApi<TrybeCreatorList>(kind === 'link' ? '/creators/admin/trybe-creators' : null);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void action
      .run(async () => {
        const base = `/creators/admin/${review.userId}`;
        if (kind === 'approve') await api.post(`${base}/approve?today=${todayLocal()}`, until ? { plusUntil: until } : {});
        else if (kind === 'decline' || kind === 'revoke') await api.post(`${base}/${kind}`, reason.trim() ? { reason: reason.trim() } : {});
        else await api.put(`${base}/trybe`, { trybeCreatorId: picked });
      }, { revalidate: false })
      .then((ok) => {
        if (!ok) return;
        onDone();
        onClose();
      });
  };
  const title = kind === 'approve' ? `Approve ${review.name}` : kind === 'decline' ? `Decline ${review.name}` : kind === 'revoke' ? `Revoke ${review.name}’s Plus` : 'Link to a Trybe creator';
  const submitLabel = kind === 'approve' ? 'Approve and turn on Plus' : kind === 'decline' ? 'Decline' : kind === 'revoke' ? 'Revoke Plus' : 'Save link';
  return (
    <Modal open onClose={onClose} title={title} onSubmit={submit} submitLabel={submitLabel} pending={action.pending} error={action.error ?? undefined}>
      {kind === 'approve' && (
        <>
          <p className="text-sm text-ink-muted">Plus turns on now and stays on while they are a creator. They are told with a notification.</p>
          <Field label="Plus ends on (optional)" hint="Leave empty for no end date; you can revoke at any time.">
            <Input type="date" min={todayLocal()} value={until} onChange={(event) => setUntil(event.target.value)} />
          </Field>
        </>
      )}
      {(kind === 'decline' || kind === 'revoke') && (
        <>
          <p className="text-sm text-ink-muted">
            {kind === 'revoke' ? 'Creator Plus ends now. A subscription they pay for is not touched.' : 'Nothing is turned on.'} They are told with a notification;
            a reason, if you give one, is shown on their creators page.
          </p>
          <Field label="Reason (optional)">
            <Textarea maxLength={CREATOR_REASON_MAX} value={reason} onChange={(event) => setReason(event.target.value)} />
          </Field>
        </>
      )}
      {kind === 'link' && (
        <div className="space-y-2">
          <p className="text-sm text-ink-muted">
            {review.trybeName ? (
              <>
                They told us they are <span className="font-medium text-ink">{review.trybeName}</span> on Trybe.
              </>
            ) : (
              'They did not give a Trybe name: find them by the name they applied with.'
            )}
          </p>
          {!trybe.data ? (
            <Spinner label="Asking Trybe…" />
          ) : trybe.data.unavailable ? (
            <p className="text-sm text-ink-faint">Trybe&rsquo;s creators are unavailable: {TRYBE_UNAVAILABLE_TEXT[trybe.data.unavailable]}</p>
          ) : !trybe.data.creators.length ? (
            <p className="text-sm text-ink-faint">Trybe lists no active creators yet.</p>
          ) : (
            <ul className="max-h-72 space-y-1 overflow-y-auto" role="radiogroup" aria-label="Trybe creators">
              {trybe.data.creators.map((creator) => (
                <li key={creator.id}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={picked === creator.id}
                    onClick={() => setPicked(creator.id)}
                    className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-left text-sm ${picked === creator.id ? 'border-accent-solid bg-accent-solid/10' : 'border-border'}`}
                  >
                    {creator.avatarUrl ? (
                      // Trybe's public CDN address, shown and never stored. Until its host is in the
                      // CSP's img-src the browser refuses it, and the circle stays empty.
                      <img
                        src={creator.avatarUrl}
                        alt=""
                        className="h-8 w-8 shrink-0 rounded-full bg-ink/10 object-cover"
                        referrerPolicy="no-referrer"
                        onError={(event) => {
                          event.currentTarget.style.visibility = 'hidden';
                        }}
                      />
                    ) : (
                      <span className="h-8 w-8 shrink-0 rounded-full bg-ink/10" aria-hidden />
                    )}
                    <span className="min-w-0 truncate">{creator.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {review.trybeCreatorId && (
            <button type="button" className="text-xs text-ink-faint underline" onClick={() => setPicked(null)}>
              Unlink
            </button>
          )}
        </div>
      )}
    </Modal>
  );
}
