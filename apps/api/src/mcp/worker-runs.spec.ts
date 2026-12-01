import { WORKER_INSTRUCTIONS } from './worker-instructions';
import { instructionsForRun, NOTHING_DUE, tbilisiTime, workerRunAt } from './worker-runs';

describe('page workers every six hours', () => {
  const at = (iso: string) => new Date(iso);

  it('decides the run from Tbilisi time by window, so a late start still does the right thing', () => {
    expect(workerRunAt(at('2026-12-01T02:00:00Z'))).toBe('plan'); // 06:00 Tbilisi
    expect(workerRunAt(at('2026-12-01T05:59:00Z'))).toBe('plan'); // 09:59
    expect(workerRunAt(at('2026-12-01T08:20:00Z'))).toBe('engage'); // 12:20
    expect(workerRunAt(at('2026-12-01T18:10:00Z'))).toBe('engage'); // 22:10, the 8-hour schedule's last run
    expect(workerRunAt(at('2026-12-01T19:59:00Z'))).toBe('engage'); // 23:59
    expect(workerRunAt(at('2026-12-01T20:05:00Z'))).toBe('nothing'); // 00:05
    expect(workerRunAt(at('2026-11-30T23:59:00Z'))).toBe('nothing'); // 03:59
    expect(tbilisiTime(at('2026-12-01T20:05:00Z')).label).toBe('00:05');
  });

  it('sends a plan run the plan and not the engage section, and the reverse', () => {
    const full = WORKER_INSTRUCTIONS.A;
    const plan = instructionsForRun(full, 'plan', '06:02');
    const engage = instructionsForRun(full, 'engage', '12:02');
    expect(plan).toContain('=== PLAN RUN ===');
    expect(plan).toContain('=== PHOTOS ===');
    expect(plan).not.toContain('=== ENGAGE RUN ===');
    expect(engage).toContain('=== ENGAGE RUN ===');
    expect(engage).not.toContain('=== PLAN RUN ===');
    expect(engage).not.toContain('=== WRITING POSTS ===');
    for (const text of [plan, engage]) {
      expect(text).toContain('WORKER: A');
      expect(text).toContain('=== HOW YOU WORK ===');
      expect(text).toContain('=== LIMITS AND FAILURES ===');
      expect(text).toContain('YOUR PAGES');
      expect(text).not.toContain('WHICH RUN THIS IS');
    }
    expect(plan).toContain('THIS RUN: a PLAN run, chosen by the app from the time (06:02 in Tbilisi)');
    // An engage run is well under the whole prompt.
    expect(engage.length).toBeLessThan(full.length * 0.6);
  });

  it('answers a run with nothing due in one line', () => {
    expect(NOTHING_DUE('00:05')).toMatch(/^Nothing due now \(00:05 in Tbilisi\)/);
  });
});
