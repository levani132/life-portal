'use client';
import clsx from 'clsx';
import { useState } from 'react';
import { Trophy } from 'lucide-react';
import {
  CHALLENGE_LENGTHS,
  CHALLENGE_METRICS,
  CHALLENGE_METRIC_TEXT,
  type ChallengeMetric,
  type ChallengeStanding,
  type ChallengeTick,
  type ChallengeView,
} from '@life-portal/shared-types';
import { addDays } from '@life-portal/shared-domain';
import { api } from '../lib/api';
import { useApi } from '../lib/hooks';
import { useAuth } from '../lib/auth-context';
import { todayLocal } from '../lib/local-day';
import { Avatar } from './avatar';
import { ErrorNote, Modal } from './ui';

/**
 * Spec 057, slice 2: challenges in a group chat. A card when one starts (with Join), a live
 * standings card anyone can share, and a sheet with everything. Others only ever see ticks and
 * totals: never what anyone ate or lifted.
 */

const MEDALS = ['🥇', '🥈', '🥉'];

function Ticks({ ticks, last = 7 }: { ticks: ChallengeTick[]; last?: number }) {
  const shown = ticks.slice(-last);
  return (
    <span className="flex shrink-0 gap-0.5" aria-label={`${ticks.filter((tick) => tick === 'hit').length} of ${ticks.length} days`}>
      {shown.map((tick, index) => (
        <span
          key={index}
          className={clsx('h-2.5 w-2.5 rounded-full', tick === 'hit' ? 'bg-success-solid' : tick === 'open' ? 'border border-dashed border-ink-faint' : 'bg-ink/15')}
          aria-hidden
        />
      ))}
    </span>
  );
}

function StandingRow({ standing, me }: { standing: ChallengeStanding; metric: ChallengeMetric; me?: string }) {
  return (
    <li className="flex items-center gap-2 py-1.5">
      <span className="w-6 shrink-0 text-center text-sm tabular">{standing.total > 0 && standing.rank <= 3 ? MEDALS[standing.rank - 1] : standing.rank}</span>
      <Avatar name={standing.person.displayName} url={standing.person.avatarUrl} size={28} />
      <span className={clsx('min-w-0 flex-1 truncate text-sm', standing.person.userId === me && 'font-semibold')}>{standing.person.userId === me ? 'You' : standing.person.displayName}</span>
      <Ticks ticks={standing.ticks} />
      <span className="w-8 shrink-0 text-right text-sm font-semibold tabular">
        {standing.total}
      </span>
    </li>
  );
}

function when(challenge: ChallengeView): string {
  if (challenge.status === 'upcoming') return `Starts ${new Date(`${challenge.startDay}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}`;
  if (challenge.status === 'finished') return 'Finished';
  return `Day ${challenge.dayNumber} of ${challenge.days}`;
}

/** A challenge in the chat: the invite, or the standings someone shared. Tapping opens the sheet. */
export function ChallengeCard({ challenge, card, onChanged }: { challenge: ChallengeView; card: 'invite' | 'standings'; onChanged?: () => void }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState(challenge);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const join = async () => {
    setBusy(true);
    setError(null);
    try {
      setCurrent(await api.post<ChallengeView>(`/challenges/${current.id}/join?today=${todayLocal()}`));
      onChanged?.();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'You could not join just now.');
    } finally {
      setBusy(false);
    }
  };
  const text = CHALLENGE_METRIC_TEXT[current.metric];
  const top = card === 'standings' ? current.standings.slice(0, 5) : current.standings.slice(0, 3);
  return (
    <>
      <div className="my-2 w-full rounded-2xl border border-border bg-surface-raised p-3 text-ink">
        <button type="button" className="block w-full text-left" onClick={() => setOpen(true)}>
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-faint">
            <Trophy size={13} aria-hidden /> {card === 'standings' ? 'Standings' : 'Challenge'} · {when(current)}
          </p>
          <p className="mt-1 font-semibold">{current.title}</p>
          <p className="text-xs text-ink-muted">{text.rule}</p>
          {top.length > 0 && current.status !== 'upcoming' && (
            <ul className="mt-2">
              {top.map((standing) => (
                <StandingRow key={standing.person.userId} standing={standing} metric={current.metric} me={user?.id} />
              ))}
            </ul>
          )}
          {current.status === 'upcoming' && <p className="mt-2 text-xs text-ink-muted">{current.participants.length} in so far</p>}
        </button>
        {!current.joined && current.canJoin && (
          <div className="mt-2 border-t border-border pt-2">
            <p className="mb-2 text-[11px] text-ink-faint">Joining shares {text.reads}, as a tick and a total. Nothing you eat or lift is shown.</p>
            <button type="button" className="btn-primary w-full" disabled={busy} onClick={() => void join()}>
              {busy ? 'Joining…' : 'Join'}
            </button>
          </div>
        )}
        {current.joined && card === 'invite' && current.status !== 'finished' && <p className="mt-2 text-xs font-medium text-success">You’re in</p>}
        {error && <ErrorNote message={error} />}
      </div>
      {open && <ChallengeSheet id={current.id} onClose={() => setOpen(false)} onChanged={(next) => setCurrent(next)} />}
    </>
  );
}

/** Everything about one challenge: rule, full standings, Join or Leave, and Share standings. */
export function ChallengeSheet({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged?: (next: ChallengeView) => void }) {
  const { user } = useAuth();
  const challenge = useApi<ChallengeView>(`/challenges/${id}?today=${todayLocal()}`);
  const [error, setError] = useState<string | null>(null);
  const [shared, setShared] = useState(false);
  const act = async (path: string, method: 'post' | 'delete') => {
    setError(null);
    try {
      const next = method === 'post' ? await api.post<ChallengeView>(path) : await api.delete<ChallengeView>(path);
      await challenge.mutate(next, { revalidate: false });
      onChanged?.(next);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'That did not work. Try again.');
    }
  };
  const view = challenge.data;
  return (
    <Modal open onClose={onClose} title={view?.title ?? 'Challenge'}>
      {view && (
        <div className="space-y-3">
          <p className="text-sm text-ink-muted">
            {CHALLENGE_METRIC_TEXT[view.metric].rule} {when(view)} · {view.days} days, ends {new Date(`${view.endDay}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}.
          </p>
          {view.standings.length > 0 ? (
            <ul className="divide-y divide-border/60">
              {view.standings.map((standing) => (
                <StandingRow key={standing.person.userId} standing={standing} metric={view.metric} me={user?.id} />
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink-muted">Nobody yet.</p>
          )}
          <p className="text-[11px] text-ink-faint">● reached · ○ today, not yet · grey missed. Only ticks and totals are shared, never what anyone ate or lifted.</p>
          {error && <ErrorNote message={error} />}
          <div className="flex flex-wrap gap-2">
            {!view.joined && view.canJoin && (
              <button type="button" className="btn-primary" onClick={() => void act(`/challenges/${id}/join?today=${todayLocal()}`, 'post')}>
                Join
              </button>
            )}
            {view.status !== 'upcoming' && (
              <button
                type="button"
                className="btn-ghost"
                disabled={shared}
                onClick={() =>
                  void api
                    .post(`/challenges/${id}/share`)
                    .then(() => setShared(true))
                    .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not share.'))
                }
              >
                {shared ? 'Shared in the chat' : 'Share standings'}
              </button>
            )}
            {view.joined && view.status !== 'finished' && (
              <button type="button" className="btn-ghost text-danger" onClick={() => void act(`/challenges/${id}/join?today=${todayLocal()}`, 'delete')}>
                Leave
              </button>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

/** A group's challenges and "New challenge", for the group sheet. */
export function GroupChallenges({ groupId }: { groupId: string }) {
  const list = useApi<ChallengeView[]>(`/challenges?groupId=${groupId}&today=${todayLocal()}`);
  const [creating, setCreating] = useState(false);
  const [opened, setOpened] = useState<string | null>(null);
  return (
    <div>
      <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-faint">Challenges</p>
      {list.data?.length ? (
        <ul className="mb-2 divide-y divide-border/60">
          {list.data.map((challenge) => (
            <li key={challenge.id}>
              <button type="button" className="press flex w-full items-center justify-between gap-2 py-2 text-left" onClick={() => setOpened(challenge.id)}>
                <span className="min-w-0 truncate text-sm font-medium">{challenge.title}</span>
                <span className="shrink-0 text-xs text-ink-muted">{when(challenge)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mb-2 text-sm text-ink-muted">None yet. Protein days, logging days, workouts: pick one and race your friends.</p>
      )}
      <button type="button" className="btn-ghost px-0 text-accent" onClick={() => setCreating(true)}>
        + New challenge
      </button>
      {creating && <NewChallengeSheet groupId={groupId} onClose={() => setCreating(false)} onCreated={() => void list.mutate()} />}
      {opened && <ChallengeSheet id={opened} onClose={() => setOpened(null)} onChanged={() => void list.mutate()} />}
    </div>
  );
}

/** Starting one: what counts, for how long, from when. */
function NewChallengeSheet({ groupId, onClose, onCreated }: { groupId: string; onClose: () => void; onCreated: () => void }) {
  const [metric, setMetric] = useState<ChallengeMetric>('protein');
  const [days, setDays] = useState<(typeof CHALLENGE_LENGTHS)[number]>(7);
  const [tomorrow, setTomorrow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const today = todayLocal();
      await api.post(`/challenges?today=${today}`, { groupId, metric, days, startDay: tomorrow ? addDays(today, 1) : today });
      onCreated();
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The challenge could not be started.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title="New challenge" submitLabel={busy ? 'Starting…' : 'Start it'} onSubmit={busy ? undefined : () => void start()}>
      <div className="space-y-3">
        <ul className="space-y-1.5">
          {CHALLENGE_METRICS.map((each) => (
            <li key={each}>
              <button type="button" aria-pressed={each === metric} className={clsx('press w-full rounded-xl border p-2.5 text-left', each === metric ? 'border-accent-solid bg-accent-solid/10' : 'border-border')} onClick={() => setMetric(each)}>
                <span className="block text-sm font-semibold">{CHALLENGE_METRIC_TEXT[each].name}</span>
                <span className="block text-xs text-ink-muted">{CHALLENGE_METRIC_TEXT[each].rule}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-1.5">
          {CHALLENGE_LENGTHS.map((each) => (
            <button key={each} type="button" aria-pressed={each === days} className={clsx('press rounded-full px-3 py-1.5 text-sm', each === days ? 'bg-accent-solid text-on-accent' : 'bg-surface-raised')} onClick={() => setDays(each)}>
              {each} days
            </button>
          ))}
        </div>
        <div className="flex gap-1.5">
          {[false, true].map((later) => (
            <button key={String(later)} type="button" aria-pressed={tomorrow === later} className={clsx('press rounded-full px-3 py-1.5 text-sm', tomorrow === later ? 'bg-accent-solid text-on-accent' : 'bg-surface-raised')} onClick={() => setTomorrow(later)}>
              {later ? 'From tomorrow' : 'From today'}
            </button>
          ))}
        </div>
        <p className="text-xs text-ink-faint">Everyone in the group can join until the end of the first day. Each person is scored against their own targets, and only ticks and totals are shared.</p>
        {error && <ErrorNote message={error} />}
      </div>
    </Modal>
  );
}
