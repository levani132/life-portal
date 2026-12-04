import type { ChallengeMetric, ChallengeTick } from '@life-portal/shared-types';
import { addDays } from './dates';
import { isOnTarget } from './badges';

/**
 * Spec 057, slice 2: scoring a challenge. Pure; "today" is always an argument. A person's day is
 * scored against their own targets, so nobody wins by being bigger.
 */

/** What a challenge reads for one person and one day (their own day). */
export interface ChallengeDayFacts {
  entries: number;
  eatenKcal: number;
  proteinG: number;
  targetKcal?: number;
  proteinTargetG?: number;
  workouts: number;
}

/** A logged day is 3 meals or 1,200 kcal: a real day, not one snack. */
export const LOGGING_DAY = { entries: 3, kcal: 1200 } as const;

/** Points for one day, and whether it counts as reached. */
export function dayPoints(metric: ChallengeMetric, facts: ChallengeDayFacts | undefined): number {
  if (!facts) return 0;
  switch (metric) {
    case 'protein':
      return facts.proteinTargetG && facts.proteinG >= facts.proteinTargetG ? 1 : 0;
    case 'onTarget':
      return isOnTarget({ day: '', eatenKcal: facts.eatenKcal, ...(facts.targetKcal ? { targetKcal: facts.targetKcal } : {}) }) ? 1 : 0;
    case 'logging':
      return facts.entries >= LOGGING_DAY.entries || facts.eatenKcal >= LOGGING_DAY.kcal ? 1 : 0;
    case 'workouts':
      return facts.workouts;
  }
}

/** Today counts the moment it is reached; until then it is open, never a miss. */
export function dayTick(points: number, day: string, today: string): ChallengeTick {
  if (points > 0) return 'hit';
  return day >= today ? 'open' : 'missed';
}

/** The challenge's days, oldest first. */
export function challengeDays(startDay: string, length: number): string[] {
  return Array.from({ length }, (_, index) => addDays(startDay, index));
}

export function challengeStatus(startDay: string, endDay: string, today: string): 'upcoming' | 'running' | 'finished' {
  if (today < startDay) return 'upcoming';
  return today > endDay ? 'finished' : 'running';
}

/** Day 1 on the start day; 0 before it; the length once it is over. */
export function challengeDayNumber(startDay: string, endDay: string, today: string): number {
  if (today < startDay) return 0;
  const last = today > endDay ? endDay : today;
  return challengeDays(startDay, 400).indexOf(last) + 1;
}

/**
 * The standings: each person's total over the days so far, with a tick for each day, best first.
 * People with the same total share a place (1, 1, 3); ties keep a stable order by id.
 */
export function challengeStandings(
  metric: ChallengeMetric,
  days: string[],
  today: string,
  members: { userId: string; facts: Map<string, ChallengeDayFacts> }[],
): { userId: string; total: number; rank: number; ticks: ChallengeTick[] }[] {
  const sofar = days.filter((day) => day <= today);
  const rows = members.map(({ userId, facts }) => {
    const points = sofar.map((day) => dayPoints(metric, facts.get(day)));
    return {
      userId,
      total: points.reduce((sum, value) => sum + value, 0),
      ticks: sofar.map((day, index) => dayTick(points[index], day, today)),
    };
  });
  rows.sort((a, b) => b.total - a.total || a.userId.localeCompare(b.userId));
  return rows.map((row, index) => ({ ...row, rank: rows.findIndex((other) => other.total === row.total) + 1 || index + 1 }));
}
