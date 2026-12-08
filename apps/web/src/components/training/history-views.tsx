'use client';

import clsx from 'clsx';
import { CalendarDays, LayoutGrid, List } from 'lucide-react';
import type { SessionListItem } from '@life-portal/shared-types';
import { addDays, weekdayOf } from '@life-portal/shared-domain';
import { DAY_BLOCKS, WEEKDAYS } from './history-row';

/** LP-116: how History is laid out, remembered on this device. */
export type HistoryLayout = 'list' | 'tiles' | 'calendar';
const KEY = 'lp.training.historyLayout';

export function readHistoryLayout(): HistoryLayout {
  try {
    const value = localStorage.getItem(KEY);
    return value === 'tiles' || value === 'calendar' ? value : 'list';
  } catch {
    return 'list';
  }
}
export function keepHistoryLayout(layout: HistoryLayout) {
  try {
    localStorage.setItem(KEY, layout);
  } catch {
    // Private mode: this page only.
  }
}

export function HistoryLayoutSwitch({ value, onChange }: { value: HistoryLayout; onChange: (layout: HistoryLayout) => void }) {
  const options: { id: HistoryLayout; label: string; icon: typeof List }[] = [
    { id: 'list', label: 'List', icon: List },
    { id: 'tiles', label: 'Tiles', icon: LayoutGrid },
    { id: 'calendar', label: 'Calendar', icon: CalendarDays },
  ];
  return (
    <div className="flex gap-1 rounded-full border border-border p-1" role="group" aria-label="History layout">
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={value === option.id}
          onClick={() => onChange(option.id)}
          className={clsx('flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium', value === option.id ? 'bg-ink text-surface' : 'text-ink-muted hover:bg-ink/5')}
        >
          <option.icon size={15} aria-hidden /> {option.label}
        </button>
      ))}
    </div>
  );
}

const title = (session: SessionListItem) => session.plan?.workoutName ?? (session.exerciseNames[0] || 'Workout');

/** Workouts as a grid of their photos, newest first; one without a photo shows its day. */
export function HistoryTiles({ sessions, onOpen }: { sessions: SessionListItem[]; onOpen: (id: string) => void }) {
  return (
    <ul className="grid grid-cols-3 gap-1.5">
      {sessions.map((session) => {
        const weekday = weekdayOf(session.day);
        return (
          <li key={session.id}>
            <button
              type="button"
              className="relative block aspect-square w-full overflow-hidden rounded-xl text-left"
              aria-label={`${title(session)}, ${session.day}`}
              onClick={() => onOpen(session.id)}
            >
              {session.photo?.thumbUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- a signed, expiring link.
                <img src={session.photo.thumbUrl} alt="" className="h-full w-full object-cover" />
              ) : (
                <span className={clsx('flex h-full w-full flex-col items-center justify-center', DAY_BLOCKS[weekday])}>
                  <span className="text-[11px] font-semibold uppercase">{WEEKDAYS[weekday]}</span>
                  <span className="text-2xl font-bold tabular-nums">{Number(session.day.slice(8, 10))}</span>
                </span>
              )}
              <span className="absolute inset-x-0 bottom-0 truncate bg-surface/75 px-1.5 py-0.5 text-[10px] font-semibold text-ink backdrop-blur-sm">
                {session.photo?.thumbUrl ? `${Number(session.day.slice(8, 10))} · ` : ''}
                {title(session)}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Months of the loaded workouts, newest first, Monday to Sunday; a day with a photo shows it. */
export function HistoryCalendar({ sessions, today, onOpen }: { sessions: SessionListItem[]; today: string; onOpen: (id: string) => void }) {
  const byDay = new Map<string, SessionListItem[]>();
  for (const session of sessions) byDay.set(session.day, [...(byDay.get(session.day) ?? []), session]);
  const months = [...new Set(sessions.map((session) => session.day.slice(0, 7)))].sort().reverse();
  return (
    <div className="space-y-5">
      {months.map((month) => {
        const first = `${month}-01`;
        const lead = (weekdayOf(first) + 6) % 7;
        const days: string[] = [];
        for (let day = first; day.startsWith(month); day = addDays(day, 1)) days.push(day);
        const label = new Date(`${first}T12:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
        return (
          <section key={month} aria-label={label}>
            <h3 className="mb-2 px-1 text-sm font-bold">{label}</h3>
            <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-semibold uppercase text-ink-faint">
              {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((letter, index) => (
                <span key={index}>{letter}</span>
              ))}
            </div>
            <div className="mt-1 grid grid-cols-7 gap-1">
              {Array.from({ length: lead }, (_, index) => (
                <span key={`lead-${index}`} />
              ))}
              {days.map((day) => {
                const items = byDay.get(day);
                const photo = items?.find((session) => session.photo?.thumbUrl)?.photo?.thumbUrl;
                const date = Number(day.slice(8, 10));
                if (!items) {
                  return (
                    <span key={day} className={clsx('flex aspect-square items-center justify-center rounded-lg text-xs tabular-nums text-ink-faint', day === today && 'ring-1 ring-accent-solid')}>
                      {date}
                    </span>
                  );
                }
                const weekday = weekdayOf(day);
                return (
                  <button
                    key={day}
                    type="button"
                    className={clsx('relative aspect-square overflow-hidden rounded-lg', !photo && DAY_BLOCKS[weekday], day === today && 'outline outline-2 outline-offset-1 outline-accent-solid')}
                    aria-label={`${items.map(title).join(', ')}, ${day}`}
                    onClick={() => onOpen(items[0].id)}
                  >
                    {photo ? (
                      <>
                        {/* eslint-disable-next-line @next/next/no-img-element -- a signed, expiring link. */}
                        <img src={photo} alt="" className="h-full w-full object-cover" />
                        <span className="absolute left-0.5 top-0.5 rounded bg-surface/75 px-1 text-[10px] font-bold tabular-nums text-ink">{date}</span>
                      </>
                    ) : (
                      <span className="text-xs font-bold tabular-nums">{date}</span>
                    )}
                    {items.length > 1 && (
                      <span className="absolute bottom-0.5 right-0.5 rounded-full bg-surface/80 px-1 text-[9px] font-bold text-ink">{items.length}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
