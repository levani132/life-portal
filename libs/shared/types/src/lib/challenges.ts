import type { IsoDate } from './common';
import type { ChatPerson } from './messages';

/**
 * Spec 057, slice 2: challenges in a group. Each scores a person's own day against their own
 * targets, so it is fair whatever someone's size or goal, and shows others only a tick per day.
 */
export const CHALLENGE_METRICS = ['protein', 'deficit', 'surplus', 'onTarget', 'logging', 'workouts'] as const;
export type ChallengeMetric = (typeof CHALLENGE_METRICS)[number];
export const CHALLENGE_LENGTHS = [7, 14, 21, 30] as const;

/**
 * What the person starting a challenge decides about what a correct day is (owner, 2026-12-04).
 * Protein: a set number of grams, or (unset) each person's own target. Deficit: how far under
 * maintenance, and a floor nobody may go under. Surplus: the range over maintenance.
 */
export interface ChallengeRules {
  proteinG?: number;
  deficitKcal?: number;
  floorKcal?: number;
  surplusMinKcal?: number;
  surplusMaxKcal?: number;
}

/**
 * The limits a creator chooses within. The floor never goes under 1,200 kcal: a deficit
 * challenge must not reward eating too little, so a creator can raise it but never lower it.
 */
export const CHALLENGE_RULE_LIMITS = {
  proteinG: { min: 30, max: 300 },
  deficitKcal: { min: 200, max: 1000, default: 300 },
  floorKcal: { min: 1200, max: 4000, default: 1200 },
  surplusKcal: { min: 100, max: 1500, defaultMin: 200, defaultMax: 700 },
} as const;

/** How each metric is named, the rule, and what joining lets the challenge read (said on Join). */
export const CHALLENGE_METRIC_TEXT: Record<ChallengeMetric, { name: string; rule: string; reads: string }> = {
  protein: { name: 'Protein days', rule: 'A day counts when you reach your own protein target.', reads: 'whether you reached your protein target each day' },
  deficit: {
    name: 'Calorie deficit',
    rule: 'A day counts when you eat 300 kcal under your maintenance, never under 1,200 kcal.',
    reads: 'whether each day’s calories were in the deficit, worked out against your maintenance from your profile',
  },
  surplus: {
    name: 'Calorie surplus',
    rule: 'A day counts when you eat 200 to 700 kcal over your maintenance.',
    reads: 'whether each day’s calories were in the surplus, worked out against your maintenance from your profile',
  },
  onTarget: { name: 'On-target days', rule: 'A day counts when your calories are within 10% of your own target.', reads: 'whether your calories were within 10% of your target each day' },
  logging: { name: 'Logging days', rule: 'A day counts when you log at least 3 meals or 1,200 kcal.', reads: 'whether you logged a full day each day' },
  workouts: { name: 'Workouts', rule: 'Each finished workout is a point.', reads: 'how many workouts you finished each day' },
};

/** One day for one person: reached, missed, or today (still open). */
export type ChallengeTick = 'hit' | 'missed' | 'open';

export interface ChallengeStanding {
  person: ChatPerson;
  total: number;
  /** 1 for the leader; people with the same total share a place. */
  rank: number;
  /** One per day so far, oldest first. */
  ticks: ChallengeTick[];
}

export interface ChallengeView {
  id: string;
  /** The group conversation, or the direct chat of a duel. */
  groupId: string;
  /** Spec 057: two friends in their direct chat. */
  duel: boolean;
  title: string;
  metric: ChallengeMetric;
  /** What a correct day is, as the creator set it (with the defaults filled in). */
  rules: ChallengeRules;
  format: 'race';
  startDay: IsoDate;
  endDay: IsoDate;
  days: number;
  /** Day 1 is the start; 0 before it starts. */
  dayNumber: number;
  status: 'upcoming' | 'running' | 'finished';
  createdBy?: string;
  joined: boolean;
  /** Joining is open until the end of the first day. */
  canJoin: boolean;
  participants: ChatPerson[];
  standings: ChallengeStanding[];
}

/** Starting one, from a group's sheet. */
export interface CreateChallengeInput {
  groupId: string;
  metric: ChallengeMetric;
  days: (typeof CHALLENGE_LENGTHS)[number];
  startDay: IsoDate;
  title?: string;
  rules?: ChallengeRules;
}
