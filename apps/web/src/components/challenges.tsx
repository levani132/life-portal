'use client';
import clsx from 'clsx';
import { useState } from 'react';
import { Trophy } from 'lucide-react';
import {
  CHALLENGE_FORMATS,
  CHALLENGE_FORMAT_TEXT,
  CHALLENGE_LENGTHS,
  CHALLENGE_TEAM_TARGET,
  type ChallengeFormat,
  CHALLENGE_METRICS,
  CHALLENGE_METRIC_TEXT,
  CHALLENGE_RULE_LIMITS,
  type ChallengeMetric,
  type ChallengeRules,
  type ChallengeStanding,
  type ChallengeTick,
  type ChallengeView,
} from '@life-portal/shared-types';
import { addDays, challengeReadsText, challengeRules, challengeRuleText } from '@life-portal/shared-domain';
import { api } from '../lib/api';
import { useApi } from '../lib/hooks';
import { useAuth } from '../lib/auth-context';
import { todayLocal } from '../lib/local-day';
import { Avatar } from './avatar';
import { ErrorNote, Input, Modal } from './ui';

/**
 * Spec 057, slice 2: challenges in a group chat. A card when one starts (with Join), a live
 * standings card anyone can share, and a sheet with everything. Others only ever see ticks and
 * totals: never what anyone ate or lifted.
 */

const MEDALS = ['🥇', '🥈', '🥉'];

function Ticks({ ticks, last = 7 }: { ticks: ChallengeTick[]; last?: number }) {
  const shown = ticks.slice(-last);
  return (
    <span role="img" className="flex shrink-0 gap-0.5" aria-label={`${ticks.filter((tick) => tick === 'hit').length} of ${ticks.length} days`}>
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
      <span className={clsx('min-w-0 flex-1 truncate text-sm', standing.person.userId === me && 'font-semibold', standing.out && 'text-ink-muted')}>
        {standing.person.userId === me ? 'You' : standing.person.displayName}
        {standing.out ? <span className="ml-1.5 text-xs font-normal text-ink-faint">out on day {standing.out}</span> : null}
      </span>
      <Ticks ticks={standing.ticks} />
      <span className="w-8 shrink-0 text-right text-sm font-semibold tabular">
        {standing.total}
      </span>
    </li>
  );
}

/** Team goal: the group's points against the target. */
function TeamBar({ team }: { team: NonNullable<ChallengeView['team']> }) {
  const share = Math.min(100, Math.round((team.total / Math.max(1, team.target)) * 100));
  return (
    <div className="mt-2">
      <div className="flex justify-between text-xs text-ink-muted">
        <span>
          Together: <span className="font-semibold text-ink tabular">{team.total}</span> of {team.target}
        </span>
        <span className="tabular">{team.reached ? 'Reached 🎉' : `${share}%`}</span>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-ink/10" role="progressbar" aria-valuemin={0} aria-valuemax={team.target} aria-valuenow={team.total}>
        <div className={clsx('h-full rounded-full', team.reached ? 'bg-success-solid' : 'bg-accent-solid')} style={{ width: `${share}%` }} />
      </div>
    </div>
  );
}

/** The end: who won (or that the team made it), in a line. */
function resultLine(challenge: ChallengeView, me?: string): string | null {
  const outcome = challenge.outcome;
  if (!outcome) return null;
  const names = (ids: string[]) => {
    const people = challenge.standings.filter((row) => ids.includes(row.person.userId)).map((row) => (row.person.userId === me ? 'You' : row.person.displayName.split(/\s+/)[0]));
    return people.length <= 2 ? people.join(' and ') : `${people.slice(0, -1).join(', ')} and ${people.at(-1)}`;
  };
  if (challenge.format === 'team') return challenge.team?.reached ? 'Goal reached: everyone wins 🎉' : 'The goal wasn’t reached this time.';
  if (!outcome.winners.length) return 'Nobody scored this time.';
  const who = names(outcome.winners);
  if (challenge.format === 'survival') return outcome.finishers.length ? `${who} lasted to the end 🏆` : `${who} lasted longest 🏆`;
  return outcome.winners.length > 1 ? `${who} share first place 🏆` : `${who} won 🏆`;
}

function when(challenge: ChallengeView): string {
  if (challenge.status === 'upcoming') return `Starts ${new Date(`${challenge.startDay}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}`;
  if (challenge.status === 'finished') return 'Finished';
  return `Day ${challenge.dayNumber} of ${challenge.days}`;
}

/** A challenge in the chat: the invite, or the standings someone shared. Tapping opens the sheet. */
export function ChallengeCard({ challenge, card, onChanged }: { challenge: ChallengeView; card: 'invite' | 'standings' | 'results'; onChanged?: () => void }) {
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
  const top = card === 'invite' ? current.standings.slice(0, 3) : current.standings.slice(0, 5);
  const result = card === 'results' || current.status === 'finished' ? resultLine(current, user?.id) : null;
  return (
    <>
      <div className="my-2 w-full rounded-2xl border border-border bg-surface-raised p-3 text-ink">
        <button type="button" className="block w-full text-left" onClick={() => setOpen(true)}>
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-faint">
            <Trophy size={13} aria-hidden /> {card === 'results' ? 'Results' : card === 'standings' ? 'Standings' : 'Challenge'} · {when(current)}
          </p>
          <p className="mt-1 font-semibold">{current.title}</p>
          {result ? (
            <p className="mt-0.5 text-sm font-medium">{result}</p>
          ) : (
            <p className="text-xs text-ink-muted">
              {current.format !== 'race' && <span className="font-medium">{CHALLENGE_FORMAT_TEXT[current.format].name}. </span>}
              {challengeRuleText(current.metric, current.rules)}
            </p>
          )}
          {current.team && current.status !== 'upcoming' && <TeamBar team={current.team} />}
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
            <p className="mb-2 text-[11px] text-ink-faint">Joining shares {challengeReadsText(current.metric, current.rules)}, as a tick and a total. Nothing you eat or lift is shown.</p>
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
          {resultLine(view, user?.id) && <p className="font-medium">{resultLine(view, user?.id)}</p>}
          {view.team && <TeamBar team={view.team} />}
          <p className="text-sm text-ink-muted">
            {view.format !== 'race' && <span className="font-medium text-ink">{CHALLENGE_FORMAT_TEXT[view.format].name}: {CHALLENGE_FORMAT_TEXT[view.format].rule} </span>}
            {challengeRuleText(view.metric, view.rules)} {when(view)} · {view.days} days, ends {new Date(`${view.endDay}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}.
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
        <p className="mb-2 text-sm text-ink-muted">None yet. Protein, a calorie deficit or surplus, logging days, workouts: pick one and race.</p>
      )}
      <button type="button" className="btn-ghost text-accent" onClick={() => setCreating(true)}>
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
  const [format, setFormat] = useState<ChallengeFormat>('race');
  const [target, setTarget] = useState('');
  const [draft, setDraft] = useState<Record<keyof ChallengeRules, string>>({
    proteinG: '',
    deficitKcal: String(CHALLENGE_RULE_LIMITS.deficitKcal.default),
    floorKcal: String(CHALLENGE_RULE_LIMITS.floorKcal.default),
    surplusMinKcal: String(CHALLENGE_RULE_LIMITS.surplusKcal.defaultMin),
    surplusMaxKcal: String(CHALLENGE_RULE_LIMITS.surplusKcal.defaultMax),
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // What the creator typed, checked by the same rule the server uses.
  const typed = Object.fromEntries(Object.entries(draft).filter(([, value]) => value.trim() !== '').map(([key, value]) => [key, Number(value)])) as ChallengeRules;
  const rules = challengeRules(metric, typed);
  const start = async () => {
    if (typeof rules === 'string') return setError(rules);
    const goal = Number(target);
    if (format === 'team' && !(Number.isInteger(goal) && goal >= CHALLENGE_TEAM_TARGET.min && goal <= CHALLENGE_TEAM_TARGET.max)) return setError(`Set the group’s target (${CHALLENGE_TEAM_TARGET.min} to ${CHALLENGE_TEAM_TARGET.max}).`);
    setBusy(true);
    setError(null);
    try {
      const today = todayLocal();
      await api.post(`/challenges?today=${today}`, { groupId, metric, days, startDay: tomorrow ? addDays(today, 1) : today, rules, format, ...(format === 'team' ? { target: goal } : {}) });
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
                <span className="block text-xs text-ink-muted">{each === metric && typeof rules !== 'string' ? challengeRuleText(each, rules) : CHALLENGE_METRIC_TEXT[each].rule}</span>
              </button>
            </li>
          ))}
        </ul>
        <div>
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-ink-faint">How it’s played</p>
          <div className="flex flex-wrap gap-1.5">
            {CHALLENGE_FORMATS.map((each) => (
              <button key={each} type="button" aria-pressed={each === format} className={clsx('press rounded-full px-3 py-1.5 text-sm', each === format ? 'bg-accent-solid text-on-accent' : 'bg-surface-raised')} onClick={() => setFormat(each)}>
                {CHALLENGE_FORMAT_TEXT[each].name}
              </button>
            ))}
          </div>
          <p className="mt-1 text-xs text-ink-muted">{CHALLENGE_FORMAT_TEXT[format].rule}</p>
          {format === 'team' && (
            <label className="mt-2 block">
              <span className="mb-1 block text-xs text-ink-muted">Target for the whole group ({metric === 'workouts' ? 'workouts' : 'days'} together)</span>
              <Input inputMode="numeric" pattern="[0-9]*" placeholder={String(days * 3)} value={target} onChange={(event) => setTarget(event.target.value.replace(/[^0-9]/g, ''))} />
            </label>
          )}
        </div>
        <RuleFields metric={metric} draft={draft} onChange={(key, value) => setDraft((now) => ({ ...now, [key]: value }))} />
        {typeof rules === 'string' && <p className="text-xs text-danger">{rules}</p>}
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

/** The numbers the creator decides: grams of protein, the deficit and its floor, the surplus range. */
function RuleFields({ metric, draft, onChange }: { metric: ChallengeMetric; draft: Record<keyof ChallengeRules, string>; onChange: (key: keyof ChallengeRules, value: string) => void }) {
  const field = (key: keyof ChallengeRules, label: string, placeholder?: string) => (
    <label className="block min-w-0 flex-1">
      <span className="mb-1 block text-xs text-ink-muted">{label}</span>
      <Input inputMode="numeric" pattern="[0-9]*" placeholder={placeholder} value={draft[key]} onChange={(event) => onChange(key, event.target.value.replace(/[^0-9]/g, ''))} />
    </label>
  );
  const limits = CHALLENGE_RULE_LIMITS;
  if (metric === 'protein') {
    return (
      <div className="space-y-1">
        {field('proteinG', 'Grams of protein a day (optional)', 'Each person’s own target')}
        <p className="text-[11px] text-ink-faint">Leave it empty and everyone aims for their own target, which is fairer across bodies.</p>
      </div>
    );
  }
  if (metric === 'deficit') {
    return (
      <div className="space-y-1">
        <div className="flex gap-2">
          {field('deficitKcal', `Under maintenance, kcal (${limits.deficitKcal.min}–${limits.deficitKcal.max})`)}
          {field('floorKcal', `Never under, kcal (${limits.floorKcal.min.toLocaleString()}+)`)}
        </div>
        <p className="text-[11px] text-ink-faint">Maintenance is each person’s own, from their profile. A day under the floor never counts, so nobody wins by starving.</p>
      </div>
    );
  }
  if (metric === 'surplus') {
    return (
      <div className="space-y-1">
        <div className="flex gap-2">
          {field('surplusMinKcal', 'At least, kcal over')}
          {field('surplusMaxKcal', 'At most, kcal over')}
        </div>
        <p className="text-[11px] text-ink-faint">Over each person’s own maintenance, from their profile.</p>
      </div>
    );
  }
  return null;
}
