import { nativePluginAvailable } from './native';

/**
 * Spec 049: the developer and the accounts in the team group see the team's screens: the board,
 * the roadmap, the error log and sync health. Moderation and people administration stay the
 * developer's alone.
 */
export function isTeam(cohort: string | undefined): boolean {
  return cohort === 'developer' || cohort === 'team';
}

/** Opens the bug report sheet from anywhere (Menu, the shake, a task on the board). */
export const REPORT_BUG_EVENT = 'lp-report-bug';
export interface BugReportFrom {
  /** The task the bug was found while testing. */
  foundInId?: string;
  foundInRef?: string;
}
export function openBugReport(from?: BugReportFrom | unknown) {
  const detail = from && typeof from === 'object' && 'foundInId' in from ? (from as BugReportFrom) : {};
  window.dispatchEvent(new CustomEvent<BugReportFrom>(REPORT_BUG_EVENT, { detail }));
}

/**
 * LP-256: whether shaking the phone opens "Report a problem", on this device: on unless the
 * person turned it off, except where the browser must ask for motion access first (Safari on an
 * iPhone, outside the app), where it waits for the switch.
 */
export const SHAKE_KEY = 'lp.shake';
export function shakeAllowed(): boolean {
  try {
    const stored = window.localStorage.getItem(SHAKE_KEY);
    if (stored) return stored === 'on';
  } catch {
    /* no storage: the default */
  }
  const motion = typeof DeviceMotionEvent !== 'undefined' ? (DeviceMotionEvent as unknown as { requestPermission?: unknown }) : undefined;
  return nativePluginAvailable('NativeChrome') || typeof motion?.requestPermission !== 'function';
}
export function setShakeAllowed(on: boolean) {
  try {
    window.localStorage.setItem(SHAKE_KEY, on ? 'on' : 'off');
  } catch {
    /* on or off for this visit only */
  }
}
