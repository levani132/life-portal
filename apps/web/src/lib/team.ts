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

/** Whether shaking the phone opens the bug report, on this device. */
export const SHAKE_KEY = 'lp.team.shake';
