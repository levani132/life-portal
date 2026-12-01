/**
 * The page workers run every six hours (owner, 2026-12-01: hourly runs used too much of
 * ChatGPT's allowance). The app, not the worker, decides what a run is, from Tbilisi time and by
 * window rather than exact hour (a scheduled run can start late), and sends only the part of the
 * instructions that run needs. A run with nothing due gets one line instead of the whole prompt.
 * See docs/playbooks/pages-assistant.md ("Workers").
 */
export type WorkerRun = 'plan' | 'engage' | 'nothing';

/** Tbilisi is UTC+4 all year (no daylight saving since 2005). */
const TBILISI_OFFSET_HOURS = 4;

export function tbilisiTime(now: Date): { hour: number; label: string } {
  const local = new Date(now.getTime() + TBILISI_OFFSET_HOURS * 3_600_000);
  const hour = local.getUTCHours();
  return { hour, label: `${String(hour).padStart(2, '0')}:${String(local.getUTCMinutes()).padStart(2, '0')}` };
}

/** 04:00–09:59 plan, 10:00–23:59 engage, otherwise nothing: every 6 or every 8 hours from 06:00 works. */
export function workerRunAt(now: Date): WorkerRun {
  const { hour } = tbilisiTime(now);
  if (hour >= 4 && hour < 10) return 'plan';
  if (hour >= 10) return 'engage';
  return 'nothing';
}

/** The sections each run needs; anything not listed (and the header) is always kept. */
const ONLY_PLAN = ['WHAT THE APP CAN DO: USE ALL OF IT', 'PLAN RUN', 'WRITING POSTS', 'PHOTOS', 'WALLPAPERS'];
const ONLY_ENGAGE = ['ENGAGE RUN'];

/**
 * The worker's full instructions cut to one run: the run's own sections and the shared ones,
 * with WHICH RUN THIS IS replaced by the run the app chose. Pure; the full text is generated
 * from the playbook by `build-workers.py`.
 */
export function instructionsForRun(full: string, run: Exclude<WorkerRun, 'nothing'>, timeLabel: string): string {
  const parts = full.split(/^(?==== [^=\n]+ ===$)/m);
  const kept = parts.filter((part) => {
    const title = /^=== ([^=\n]+) ===$/m.exec(part)?.[1];
    if (!title) return true;
    if (run === 'plan') return !ONLY_ENGAGE.includes(title);
    return !ONLY_PLAN.includes(title);
  });
  const thisRun =
    run === 'plan'
      ? `THIS RUN: a PLAN run, chosen by the app from the time (${timeLabel} in Tbilisi). Do the PLAN RUN.`
      : `THIS RUN: an ENGAGE run, chosen by the app from the time (${timeLabel} in Tbilisi). Do the ENGAGE RUN only. Photos, wallpapers, new pages and new posts belong to the plan run: leave them for it, even for a page that lacks them.`;
  return kept.join('').replace(/WHICH RUN THIS IS:[\s\S]*?(?=\nYOUR PAGES)/, `${thisRun}\n`);
}

export const NOTHING_DUE = (timeLabel: string) =>
  `Nothing due now (${timeLabel} in Tbilisi). Plan runs are 04:00–09:59 and engage runs 10:00–23:59. Reply "Nothing due now." and stop.`;
