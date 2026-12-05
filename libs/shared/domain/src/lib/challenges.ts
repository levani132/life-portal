import { CHALLENGE_METRIC_TEXT, CHALLENGE_RULE_LIMITS, type ChallengeFormat, type ChallengeMetric, type ChallengeRules, type ChallengeTick } from '@life-portal/shared-types';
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
  /** The person's maintenance (TDEE) that day, from their profile; unknown without one. */
  maintenanceKcal?: number;
  workouts: number;
}

/** A logged day is 3 meals or 1,200 kcal: a real day, not one snack. */
export const LOGGING_DAY = { entries: 3, kcal: 1200 } as const;

const loggedDay = (facts: ChallengeDayFacts) => facts.entries >= LOGGING_DAY.entries || facts.eatenKcal >= LOGGING_DAY.kcal;

/**
 * A challenge's rules with the defaults filled in, keeping only what its metric uses, or the
 * reason they cannot be used. The floor is never under 1,200 kcal.
 */
export function challengeRules(metric: ChallengeMetric, input: ChallengeRules = {}): ChallengeRules | string {
  const limits = CHALLENGE_RULE_LIMITS;
  const within = (value: number, min: number, max: number) => Number.isInteger(value) && value >= min && value <= max;
  if (metric === 'protein') {
    if (input.proteinG === undefined) return {};
    return within(input.proteinG, limits.proteinG.min, limits.proteinG.max) ? { proteinG: input.proteinG } : `Protein is ${limits.proteinG.min} to ${limits.proteinG.max} g.`;
  }
  if (metric === 'deficit') {
    const deficitKcal = input.deficitKcal ?? limits.deficitKcal.default;
    const floorKcal = input.floorKcal ?? limits.floorKcal.default;
    if (!within(deficitKcal, limits.deficitKcal.min, limits.deficitKcal.max)) return `The deficit is ${limits.deficitKcal.min} to ${limits.deficitKcal.max} kcal.`;
    if (!within(floorKcal, limits.floorKcal.min, limits.floorKcal.max)) return `The floor is ${limits.floorKcal.min.toLocaleString('en')} kcal or more.`;
    return { deficitKcal, floorKcal };
  }
  if (metric === 'surplus') {
    const surplusMinKcal = input.surplusMinKcal ?? limits.surplusKcal.defaultMin;
    const surplusMaxKcal = input.surplusMaxKcal ?? limits.surplusKcal.defaultMax;
    const { min, max } = limits.surplusKcal;
    if (!within(surplusMinKcal, min, max) || !within(surplusMaxKcal, min, max)) return `The surplus is ${min} to ${max} kcal.`;
    if (surplusMaxKcal - surplusMinKcal < 100) return 'Leave at least 100 kcal between the smallest and largest surplus.';
    return { surplusMinKcal, surplusMaxKcal };
  }
  return {};
}

const kcal = (value: number) => `${value.toLocaleString('en')} kcal`;

/** The rule in words, as the card and the join line say it. */
export function challengeRuleText(metric: ChallengeMetric, rules: ChallengeRules = {}): string {
  if (metric === 'protein' && rules.proteinG) return `A day counts when you eat at least ${rules.proteinG} g of protein.`;
  if (metric === 'deficit' && rules.deficitKcal && rules.floorKcal) {
    return `A day counts when you eat at least ${kcal(rules.deficitKcal)} under your maintenance, never under ${kcal(rules.floorKcal)}, on a fully logged day.`;
  }
  if (metric === 'surplus' && rules.surplusMinKcal && rules.surplusMaxKcal) {
    return `A day counts when you eat ${rules.surplusMinKcal} to ${kcal(rules.surplusMaxKcal)} over your maintenance.`;
  }
  return CHALLENGE_METRIC_TEXT[metric].rule;
}

/** What joining lets the challenge read, for the join line. */
export function challengeReadsText(metric: ChallengeMetric, rules: ChallengeRules = {}): string {
  if (metric === 'protein' && rules.proteinG) return `whether you ate ${rules.proteinG} g of protein each day`;
  return CHALLENGE_METRIC_TEXT[metric].reads;
}

/** Points for one day, and whether it counts as reached. */
export function dayPoints(metric: ChallengeMetric, facts: ChallengeDayFacts | undefined, rules: ChallengeRules = {}): number {
  if (!facts) return 0;
  switch (metric) {
    case 'protein': {
      const target = rules.proteinG ?? facts.proteinTargetG;
      return target && facts.proteinG >= target ? 1 : 0;
    }
    case 'deficit': {
      // Without a maintenance there is no deficit to measure; a half-logged day is not one either.
      if (!facts.maintenanceKcal || !loggedDay(facts)) return 0;
      const deficit = rules.deficitKcal ?? CHALLENGE_RULE_LIMITS.deficitKcal.default;
      const floor = Math.max(CHALLENGE_RULE_LIMITS.floorKcal.min, rules.floorKcal ?? 0);
      return facts.eatenKcal <= facts.maintenanceKcal - deficit && facts.eatenKcal >= floor ? 1 : 0;
    }
    case 'surplus': {
      if (!facts.maintenanceKcal || !loggedDay(facts)) return 0;
      const min = rules.surplusMinKcal ?? CHALLENGE_RULE_LIMITS.surplusKcal.defaultMin;
      const max = rules.surplusMaxKcal ?? CHALLENGE_RULE_LIMITS.surplusKcal.defaultMax;
      return facts.eatenKcal >= facts.maintenanceKcal + min && facts.eatenKcal <= facts.maintenanceKcal + max ? 1 : 0;
    }
    case 'onTarget':
      return isOnTarget({ day: '', eatenKcal: facts.eatenKcal, ...(facts.targetKcal ? { targetKcal: facts.targetKcal } : {}) }) ? 1 : 0;
    case 'logging':
      return loggedDay(facts) ? 1 : 0;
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

/** One person's place in a challenge. `out` (survival): the day number they first missed. */
export interface ChallengeStandingRow {
  userId: string;
  total: number;
  rank: number;
  ticks: ChallengeTick[];
  out?: number;
}

/**
 * The standings: each person's total over the days so far, with a tick for each day, best first.
 * `today` is the reader's day: after the end every day is closed. Race and team: by total, equal
 * totals sharing a place (1, 1, 3). Survival: a missed day puts you out; those still in come
 * first, then those who lasted longest; a day after going out no longer counts.
 */
export function challengeStandings(
  metric: ChallengeMetric,
  days: string[],
  today: string,
  members: { userId: string; facts: Map<string, ChallengeDayFacts> }[],
  rules: ChallengeRules = {},
  format: ChallengeFormat = 'race',
): ChallengeStandingRow[] {
  const sofar = days.filter((day) => day <= today);
  const rows = members.map(({ userId, facts }) => {
    const points = sofar.map((day) => dayPoints(metric, facts.get(day), rules));
    const ticks = sofar.map((day, index) => dayTick(points[index], day, today));
    const missed = format === 'survival' ? ticks.indexOf('missed') : -1;
    const counted = missed >= 0 ? points.slice(0, missed) : points;
    return {
      userId,
      total: counted.reduce((sum, value) => sum + value, 0),
      ticks: missed >= 0 ? ticks.slice(0, missed + 1) : ticks,
      ...(missed >= 0 ? { out: missed + 1 } : {}),
    };
  });
  // Survival: still in ranks above any day out; a later day out above an earlier one.
  const lasted = (row: { out?: number }) => row.out ?? Number.POSITIVE_INFINITY;
  const better = (a: (typeof rows)[number], b: (typeof rows)[number]) => (format === 'survival' ? lasted(b) - lasted(a) || b.total - a.total : b.total - a.total);
  rows.sort((a, b) => better(a, b) || a.userId.localeCompare(b.userId));
  return rows.map((row) => ({ ...row, rank: rows.findIndex((other) => better(other, row) === 0) + 1 }));
}

/** Team goal: everyone's points together against the target. */
export function challengeTeam(standings: { total: number }[], target: number): { total: number; target: number; reached: boolean } {
  const total = standings.reduce((sum, row) => sum + row.total, 0);
  return { total, target, reached: total >= target };
}

/**
 * Who finished and who won a challenge that is over, for the results card and the badges.
 * Race (and a duel): everyone finished; first place wins, if they scored. Survival: those still in
 * finished and won; when nobody lasted, the last ones out win. Team: everyone finished; everyone
 * wins if the target was reached.
 */
export function challengeOutcome(format: ChallengeFormat, standings: ChallengeStandingRow[], target?: number): { finishers: string[]; winners: string[] } {
  const everyone = standings.map((row) => row.userId);
  if (format === 'team') return { finishers: everyone, winners: challengeTeam(standings, target ?? 0).reached && target ? everyone : [] };
  if (format === 'survival') {
    const alive = standings.filter((row) => row.out === undefined).map((row) => row.userId);
    if (alive.length) return { finishers: alive, winners: alive };
    const last = Math.max(0, ...standings.map((row) => row.out ?? 0));
    return { finishers: [], winners: last ? standings.filter((row) => row.out === last).map((row) => row.userId) : [] };
  }
  return { finishers: everyone, winners: standings.filter((row) => row.rank === 1 && row.total > 0).map((row) => row.userId) };
}

/** Survival's evening nudge: still in, and today not reached yet. */
export function needsNudge(row: ChallengeStandingRow | undefined): boolean {
  return !!row && row.out === undefined && row.ticks.at(-1) === 'open';
}
