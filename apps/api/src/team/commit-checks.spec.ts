import { ciOf, mergeRun, type StoredCheck } from './commit-checks';

const run = (name: string, id: number, attempt: number, status: string, conclusion: string | null = null) => ({
  name,
  id,
  run_attempt: attempt,
  status,
  conclusion,
  html_url: `https://github.com/o/r/actions/runs/${id}/attempts/${attempt}`,
});

describe('LP-174: a commit\'s checks', () => {
  it('a re-run that passes replaces the failure', () => {
    let checks: StoredCheck[] = [];
    checks = mergeRun(checks, run('CI', 1, 1, 'completed', 'success'));
    checks = mergeRun(checks, run('e2e', 2, 1, 'completed', 'failure'));
    expect(ciOf(checks)).toBe('failure');
    checks = mergeRun(checks, run('e2e', 2, 2, 'in_progress'));
    expect(ciOf(checks)).toBe('pending');
    checks = mergeRun(checks, run('e2e', 2, 2, 'completed', 'success'));
    expect(ciOf(checks)).toBe('success');
    expect(checks.find((check) => check.name === 'e2e')?.url).toContain('/attempts/2');
  });

  it('a late delivery of an older attempt or run changes nothing', () => {
    let checks = mergeRun([], run('e2e', 5, 2, 'completed', 'success'));
    checks = mergeRun(checks, run('e2e', 5, 1, 'completed', 'failure'));
    checks = mergeRun(checks, run('e2e', 4, 1, 'completed', 'failure'));
    expect(ciOf(checks)).toBe('success');
  });

  it('one failing workflow fails the commit while the others pass, and nothing is undefined', () => {
    expect(ciOf([])).toBeUndefined();
    const checks = mergeRun(mergeRun([], run('android', 1, 1, 'completed', 'success')), run('integration', 2, 1, 'completed', 'failure'));
    expect(ciOf(checks)).toBe('failure');
    expect(checks.map((check) => `${check.name}:${check.state}`)).toEqual(['android:success', 'integration:failure']);
    expect(ciOf(mergeRun([], run('ios', 3, 1, 'completed', 'skipped')))).toBe('success');
  });
});
