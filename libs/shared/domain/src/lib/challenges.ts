import { CHALLENGE_METRIC_TEXT, CHALLENGE_RULE_LIMITS, type ChallengeMetric, type ChallengeRules, type ChallengeTick } from '@life-portal/shared-types';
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

/**
 * The standings: each person's total over the days so far, with a tick for each day, best first.
 * People with the same total share a place (1, 1, 3); ties keep a stable order by id.
 */
export function challengeStandings(
  metric: ChallengeMetric,
  days: string[],
  today: string,
  members: { userId: string; facts: Map<string, ChallengeDayFacts> }[],
  rules: ChallengeRules = {},
): { userId: string; total: number; rank: number; ticks: ChallengeTick[] }[] {
  const sofar = days.filter((day) => day <= today);
  const rows = members.map(({ userId, facts }) => {
    const points = sofar.map((day) => dayPoints(metric, facts.get(day), rules));
    return {
      userId,
      total: points.reduce((sum, value) => sum + value, 0),
      ticks: sofar.map((day, index) => dayTick(points[index], day, today)),
    };
  });
  rows.sort((a, b) => b.total - a.total || a.userId.localeCompare(b.userId));
  return rows.map((row, index) => ({ ...row, rank: rows.findIndex((other) => other.total === row.total) + 1 || index + 1 }));
}
