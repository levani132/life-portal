'use client';

import { useState } from 'react';
import { Clock, Flame, Info, Star, Trophy, Zap } from 'lucide-react';
import type { PortalState, TrainingLevel, TrainingSummary } from '@life-portal/shared-types';
import { formatRecordValue } from '@life-portal/shared-domain';
import { useApi } from '../../lib/hooks';
import { useWorkoutDay } from '../../lib/training';
import { Modal } from '../ui';
import { RankJourney } from './rank-journey';

/** `1:05` for an hour and five minutes, `25m` under an hour. Display only. */
function shortTime(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
}

function lastLabel(days: number | undefined): string {
  if (days === undefined) return '—';
  if (days === 0) return 'Today';
  // LP-304: "1d ago", not "Yesterday": a third of a phone's width breaks the word in two.
  return `${days}d ago`;
}

/**
 * The top of Training (spec 024): this week at a glance on a gradient, from the same summary the
 * Home card reads. It shows where the week stands; its one control is the `action` slot at the top
 * right, where the page puts Training's settings gear. Hidden on the Workout tab while a workout
 * is open (`hidden`, decided by the page, which then moves the gear to the tab strip).
 */
export function TrainingHero({ hidden = false, action }: { hidden?: boolean; action?: React.ReactNode }) {
  const today = useWorkoutDay()();
  const { data } = useApi<TrainingSummary>(`/training/summary?today=${today}`);
  const portal = useApi<PortalState>('/portal');
  const enabled = !!portal.data?.access.trainingLevels;
  const level = useApi<TrainingLevel>(enabled ? `/training/level?today=${today}` : null);
  const [ranks, setRanks] = useState(false);
  const [streak, setStreak] = useState(false);
  // On the Workout tab the open workout's own header says all of this; keep it near the top.
  if (hidden) return null;
  return (
    <>
      <TrainingHeroView
        summary={data}
        level={enabled ? level.data : undefined}
        action={action}
        onRanks={portal.data?.access.trainingRanks ? () => setRanks(true) : undefined}
        onStreak={() => setStreak(true)}
      />
      {/* Outside the hero: its backdrop blur would trap a fixed modal, and its white text would leak in. */}
      <Modal open={ranks} onClose={() => setRanks(false)} title="Strength ranks" wide>
        <RankJourney tournaments={!!portal.data?.access.tournaments} />
      </Modal>
      <Modal open={streak} onClose={() => setStreak(false)} title="Your streak">
        {data?.streak && <StreakExplained streak={data.streak} />}
      </Modal>
    </>
  );
}

/**
 * The hero itself, from data (spec 046): the Training page passes your own summary and level; a
 * portal passes what its owner shares (`PortalTraining.workouts.summary`). `visitor` words it
 * as a plain account of someone else's week, without the encouragement meant for you.
 */
export function TrainingHeroView({
  summary: data,
  level,
  action,
  onRanks,
  onStreak,
  visitor,
}: {
  summary?: Pick<TrainingSummary, 'workoutsThisWeek' | 'secondsThisWeek' | 'latestRecord' | 'daysSinceLast' | 'weightUnit' | 'openSessionId'> &
    Partial<Pick<TrainingSummary, 'otherWorkoutsThisWeek' | 'streak'>>;
  level?: Pick<TrainingLevel, 'level' | 'xpIntoLevel' | 'xpForLevel'>;
  action?: React.ReactNode;
  onRanks?: () => void;
  /** LP-291: your own hero only: the streak opens what it is made of. */
  onStreak?: () => void;
  visitor?: boolean;
}) {
  const workouts = data?.workoutsThisWeek ?? 0;
  const others = data?.otherWorkoutsThisWeek ?? 0;
  const line = !data
    ? visitor
      ? 'Training level'
      : 'Loading your week…'
    : data.openSessionId
      ? 'Workout in progress. Keep going.'
      : data.latestRecord
        ? `New record: ${data.latestRecord.exerciseName}, ${formatRecordValue(data.latestRecord, data.weightUnit)}`
        : visitor
          ? workouts === 0
            ? 'No workouts yet this week.'
            : `${workouts} ${workouts === 1 ? 'workout' : 'workouts'} this week.`
          : workouts === 0
            ? others
              ? `${others} from other apps this week.`
              : 'A fresh week. Time to get moving.'
            : workouts === 1
              ? 'One workout down this week. Nice start.'
              : `${workouts} workouts down this week. Nice work.`;

  return (
    <section className="relative mb-4 overflow-hidden rounded-2xl bg-gradient-to-br from-train-pull-solid via-train-arms-solid to-train-cardio-solid p-4 text-white shadow-lg shadow-train-arms-solid/20 sm:p-5">
      <div aria-hidden className="pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full bg-white/10" />
      <div aria-hidden className="pointer-events-none absolute -bottom-16 right-16 h-32 w-32 rounded-full bg-white/10" />
      <div className="relative">
        <div className="flex items-start gap-3">
          <div className="flex-1">
            <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-white/80">
              {data?.openSessionId ? <Zap className="h-3.5 w-3.5" /> : <Flame className="h-3.5 w-3.5" />}
              This week
            </p>
            <p className="mt-1 break-words text-base font-semibold sm:text-lg">{line}</p>
          </div>
          {action}
        </div>
        {/* A visitor shown only the level has no week to count. */}
        {!(visitor && !data) && <dl className="mt-4 grid grid-cols-3 gap-2">
          {/* LP-153: other apps' workouts beside ours, never added to them (a portal never has them). */}
          <Stat
            icon={<Flame className="h-4 w-4" />}
            value={others ? `${workouts} +${others}` : String(workouts)}
            label={others ? '+ other apps' : workouts === 1 ? 'workout' : 'workouts'}
          />
          <Stat icon={<Clock className="h-4 w-4" />} value={shortTime(data?.secondsThisWeek ?? 0)} label="time" />
          {data?.latestRecord ? (
            <Stat icon={<Trophy className="h-4 w-4" />} value="PR" label="new record" />
          ) : (
            <Stat icon={<Zap className="h-4 w-4" />} value={data?.openSessionId ? 'Now' : lastLabel(data?.daysSinceLast)} label="last workout" />
          )}
        </dl>}
        {/* LP-273: alive while every week has a workout; the number is the days trained in it. */}
        {data?.streak &&
          (() => {
            const text =
              data.streak.days > 0
                ? `${data.streak.days}-day streak · ${data.streak.weeks} ${data.streak.weeks === 1 ? 'week' : 'weeks'} in a row`
                : 'One workout this week starts a streak';
            const content = (
              <>
                <Flame className="h-4 w-4 shrink-0" aria-hidden />
                {text}
                {onStreak && <Info className="h-3.5 w-3.5 shrink-0 text-white/70" aria-hidden />}
              </>
            );
            return onStreak ? (
              <button type="button" onClick={onStreak} className="mt-3 flex items-center gap-1.5 text-left text-sm font-semibold">
                {content}
              </button>
            ) : (
              <p className="mt-3 flex items-center gap-1.5 text-sm font-semibold">{content}</p>
            );
          })()}
        {level && <LevelBar data={level} onRanks={onRanks} />}
      </div>
    </section>
  );
}

/**
 * The uncapped training level (issue #5a), with the `trainingLevels` flag: a measure of how much
 * you have trained, not how strong you are, so it never sits next to a strength figure. Hidden
 * until it loads, and when the flag is off.
 */
function LevelBar({ data, onRanks }: { data: Pick<TrainingLevel, 'level' | 'xpIntoLevel' | 'xpForLevel'>; onRanks?: () => void }) {
  const toNext = data.xpForLevel - data.xpIntoLevel;
  return (
    <div className="mt-3 rounded-xl bg-white/15 px-3 py-2 backdrop-blur-sm">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="flex items-center gap-1.5 font-bold">
          <Star className="h-4 w-4 text-white/80" aria-hidden /> Level {data.level}
        </span>
        <span className="break-words text-[11px] tabular-nums text-white/80">
          {toNext} XP to level {data.level + 1}
        </span>
      </div>
      {onRanks && (
        <button type="button" className="mt-1 text-[11px] font-semibold text-white underline underline-offset-2" onClick={onRanks}>
          All strength ranks
        </button>
      )}
      <div
        className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/25"
        role="progressbar"
        aria-label={`Training level ${data.level}: ${data.xpIntoLevel} of ${data.xpForLevel} XP`}
        aria-valuemin={0}
        aria-valuemax={data.xpForLevel}
        aria-valuenow={data.xpIntoLevel}
      >
        <div
          className="h-full rounded-full bg-white transition-[width] duration-500 motion-reduce:transition-none"
          style={{ width: `${Math.round((data.xpIntoLevel / data.xpForLevel) * 100)}%` }}
        />
      </div>
    </div>
  );
}

function Stat({ icon, value, label }: { icon: React.ReactNode; value: string; label: string }) {
  return (
    <div className="rounded-xl bg-white/15 px-3 py-2 backdrop-blur-sm">
      <dt className="sr-only">{label}</dt>
      <dd>
        <span className="flex items-center gap-1 text-white/80">{icon}</span>
        <span className="mt-1 block break-words text-xl font-bold tabular-nums leading-tight">{value}</span>
        <span className="block break-words text-[11px] leading-tight text-white/80">{label}</span>
      </dd>
    </div>
  );
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/**
 * LP-291 (owner, 2026-12-09): what the streak is, and how much of it came from workouts imported
 * from the app used before. Friends see only the part logged here (a portal leaves imports out).
 */
function StreakExplained({ streak }: { streak: NonNullable<TrainingSummary['streak']> }) {
  const imported = streak.imported ?? { weeks: 0, days: 0 };
  return (
    <div className="space-y-3 text-sm">
      <p>
        {streak.days > 0
          ? `${plural(streak.days, 'day', 'days')} trained, ${plural(streak.weeks, 'week', 'weeks')} in a row.`
          : 'No streak yet.'}{' '}
        <span className="text-ink-muted">It keeps going while every week, Monday to Sunday, has a workout; rest days never break it.</span>
      </p>
      {imported.days > 0 && (
        <dl className="grid grid-cols-2 gap-2">
          <div className="rounded-xl border border-border p-3">
            <dt className="text-xs text-ink-muted">With this app</dt>
            <dd className="mt-0.5 font-semibold tabular">{plural(streak.days - imported.days, 'day', 'days')}</dd>
            <dd className="text-xs text-ink-muted tabular">{plural(streak.weeks - imported.weeks, 'week', 'weeks')}</dd>
          </div>
          <div className="rounded-xl border border-border p-3">
            <dt className="text-xs text-ink-muted">From your previous app</dt>
            <dd className="mt-0.5 font-semibold tabular">{plural(imported.days, 'day', 'days')}</dd>
            <dd className="text-xs text-ink-muted tabular">{plural(imported.weeks, 'week', 'weeks')}</dd>
          </div>
        </dl>
      )}
      {imported.days > 0 && (
        <p className="text-xs text-ink-muted">
          Imported workouts count toward your own streak. People who see your training see only the part logged here
          {streak.withoutImports ? ` (${plural(streak.withoutImports.days, 'day', 'days')})` : ''}.
        </p>
      )}
    </div>
  );
}
