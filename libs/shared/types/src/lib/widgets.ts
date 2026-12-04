import type { IsoDate } from './common';

/**
 * LP-143: `GET /widgets/today`, what the phone's home-screen and lock-screen widgets show. The app
 * fetches it and hands it to the native widget (App Group on iOS, preferences on Android); the
 * widget never calls the API itself. Each part is absent when its module is off.
 */
export interface WidgetSnapshot {
  /** The diary day it describes (the person's day, with `dayStartHour`). */
  day: IsoDate;
  /** A meal logged before this hour belongs to the previous day; the widget rolls over with it. */
  dayStartHour: number;
  food?: {
    eatenKcal: number;
    targetKcal?: number;
    proteinEatenG: number;
    proteinTargetG?: number;
    /** Days in a row with something logged, up to today (or yesterday while today is empty). */
    loggingStreakDays: number;
    loggedToday: boolean;
  };
  training?: {
    workoutsThisWeek: number;
    /** Weeks in a row with a workout. */
    streakWeeks: number;
    /** A workout is open now. */
    inProgress: boolean;
    next?: { planName: string; workoutName: string };
  };
}
