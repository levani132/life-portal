'use client';

import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { SessionDetail } from '@life-portal/shared-types';
import { nativePluginAvailable } from './native';

/**
 * LP-135/136: the open workout on the lock screen. On an iPhone a Live Activity (lock screen and
 * Dynamic Island), on Android an ongoing notification (a Live Update on Android 16). The web app
 * decides what it says (`liveWorkoutState`) and sends it on every change; the phone draws it and
 * ticks the clocks itself (elapsed time, the rest countdown), and sends the buttons back:
 * `setDone`, `addRest` (+30 s), `restMore` / `restLess` (±15 s, LP-143's widget) and `open`. The
 * widget's weight and reps − / + are kept by the phone for the rest of that exercise's sets and
 * never reach the page: the sets they log say what was lifted.
 */
export interface LiveWorkoutState {
  sessionId: string;
  title: string;
  startedAt: string;
  /** The exercise to do now; absent once every exercise is done. */
  exercise?: string;
  /** "Set 3 of 4". */
  setLabel?: string;
  /** What that set will log, as the person reads it: "60 kg × 10". */
  setDetail?: string;
  /** When the rest after the last set ends, while one runs. */
  restEndsAt?: string;
  /** When that rest began (the last set), for the lock screen's rest bar. */
  restStartedAt?: string;
  /** Whether Set done can log the next set as planned. */
  canLogSet: boolean;
  /** Paused: the clock stands still at `elapsedSeconds`. */
  paused?: boolean;
  elapsedSeconds?: number;
  /**
   * The phone logs Set done itself (the page is asleep while the phone is locked): where, with
   * this workout's key, and the next sets as planned. Without it, Set done is handed to the page.
   */
  lockScreen?: {
    url: string;
    key: string;
    steps: LiveWorkoutStep[];
    /** LP-143: how the phone writes a weight it changed with the widget's − / + ("62.5 kg"). */
    unit?: 'kg' | 'lb';
  };
}

/** One press of Set done, worked out ahead (`lockScreenSteps`). */
export interface LiveWorkoutStep {
  workoutExerciseId: string;
  /**
   * LP-143: what the set records, so the phone's widget offers − / + for weight only on
   * weight × reps sets and for reps only where there are reps.
   */
  measure?: string;
  /** The set, as `POST /training/live-workout/sets` takes it; the phone adds `loggedAt`. */
  body: Record<string, unknown> & { requestId: string; id: string };
  /** What the lock screen shows once it is logged. */
  after: { exercise?: string; setLabel?: string; setDetail?: string; restSeconds: number };
}

/**
 * `setLogged`: the phone logged a set itself; the page only needs to fetch the workout again.
 * `setDone`: the phone could not (no key, or offline), so the page logs it.
 */
export type LiveWorkoutAction = 'setDone' | 'setLogged' | 'addRest' | 'restMore' | 'restLess' | 'open';

/** LP-143: the home-screen widget's ±15 s on a running rest (the in-app timer's steps). */
export const WIDGET_REST_STEP = 15;

interface LpLiveWorkoutPlugin {
  update(state: LiveWorkoutState): Promise<void>;
  end(options: Record<string, never>): Promise<void>;
  /** Whether the workout can show outside the app and ring when a rest ends. */
  status(): Promise<LiveWorkoutStatus>;
  requestPermission(): Promise<Pick<LiveWorkoutStatus, 'notifications'>>;
  /** Android only: the system page that allows exact alarms. */
  openExactAlarmSettings(): Promise<void>;
  addListener(event: 'liveWorkoutAction', listener: (data: { action: LiveWorkoutAction; sessionId?: string }) => void): Promise<PluginListenerHandle>;
}

export interface LiveWorkoutStatus {
  notifications: 'granted' | 'denied' | 'prompt';
  /** iPhone: Live Activities allowed for the app; Android: its notifications are on. */
  lockScreen: boolean;
  /** Android 12+: whether "Alarms & reminders" is allowed, so "Rest over" rings on time. */
  exactAlarms?: boolean;
}

export const LpLiveWorkout = registerPlugin<LpLiveWorkoutPlugin>('LpLiveWorkout');

export function liveWorkoutAvailable(): boolean {
  return nativePluginAvailable('LpLiveWorkout');
}

/** Seconds of rest added by the lock screen's button. */
export const LOCK_SCREEN_EXTRA_REST = 30;

/**
 * What the lock screen shows for an open workout. Pure: the rest's end is when the last set was
 * logged plus its rest (with the ±15 s and +30 s already chosen), and only while still ahead.
 */
export function liveWorkoutState(input: {
  session: Pick<SessionDetail, 'id' | 'startedAt' | 'lastSetAt' | 'plan' | 'pauses'>;
  current?: { name: string; done: number; goal: number; detail?: string };
  restSeconds: number;
  rest: { skipped: boolean; addSeconds: number };
  canLogSet: boolean;
  now: number;
}): LiveWorkoutState {
  const { session, current, rest } = input;
  // The phone counts up from `startedAt`: moved later by every pause already over, so its clock
  // leaves them out. While paused it shows the time at the pause, standing still.
  const pauses = session.pauses ?? [];
  const over = pauses.filter((pause) => pause.until).reduce((sum, pause) => sum + Math.max(0, Date.parse(pause.until!) - Date.parse(pause.at)), 0);
  const effectiveStart = Date.parse(session.startedAt) + over;
  const open = pauses.find((pause) => !pause.until);
  const total = input.restSeconds + rest.addSeconds;
  const restEnd = session.lastSetAt && !rest.skipped && total > 0 ? Date.parse(session.lastSetAt) + total * 1000 : null;
  return {
    sessionId: session.id,
    title: session.plan?.workoutName ?? 'Workout',
    startedAt: new Date(effectiveStart).toISOString(),
    ...(open ? { paused: true, elapsedSeconds: Math.max(0, Math.floor((Date.parse(open.at) - effectiveStart) / 1000)) } : {}),
    ...(current
      ? {
          exercise: current.name,
          setLabel: current.goal > 0 ? `Set ${Math.min(current.done + 1, current.goal)} of ${current.goal}` : `Set ${current.done + 1}`,
          ...(current.detail ? { setDetail: current.detail } : {}),
        }
      : {}),
    ...(!open && restEnd !== null && restEnd > input.now && session.lastSetAt
      ? { restEndsAt: new Date(restEnd).toISOString(), restStartedAt: session.lastSetAt }
      : {}),
    canLogSet: input.canLogSet,
  };
}
