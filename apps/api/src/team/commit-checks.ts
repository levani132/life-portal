import type { TeamCommitCheck, TeamTaskCommit } from '@life-portal/shared-types';

/**
 * LP-174: a commit's CI, one entry per GitHub Actions workflow. Each workflow keeps only its
 * newest run (by run id, then attempt), so re-running a failed workflow, or running it again
 * after a fix, replaces the failure instead of being outvoted by it forever.
 */
export interface StoredCheck extends TeamCommitCheck {
  runId: number;
  attempt: number;
}

export interface WorkflowRunEvent {
  name?: string;
  id?: number;
  run_attempt?: number;
  status?: string;
  conclusion?: string | null;
  html_url?: string;
}

export function checkState(run: WorkflowRunEvent): TeamCommitCheck['state'] {
  if (run.status !== 'completed') return 'pending';
  return run.conclusion === 'success' || run.conclusion === 'skipped' || run.conclusion === 'neutral' ? 'success' : 'failure';
}

/** The checks with this run in place of its workflow's older one; an older delivery changes nothing. */
export function mergeRun(checks: readonly StoredCheck[], run: WorkflowRunEvent): StoredCheck[] {
  const name = run.name ?? 'CI';
  const next: StoredCheck = { name, state: checkState(run), runId: run.id ?? 0, attempt: run.run_attempt ?? 1, ...(run.html_url ? { url: run.html_url } : {}) };
  const current = checks.find((check) => check.name === name);
  if (current && (current.runId > next.runId || (current.runId === next.runId && current.attempt > next.attempt))) return [...checks];
  return [...checks.filter((check) => check.name !== name), next].sort((a, b) => a.name.localeCompare(b.name));
}

/** All of them together: failed if any failed, waiting if any is still running, else passed. */
export function ciOf(checks: readonly TeamCommitCheck[]): TeamTaskCommit['ci'] | undefined {
  if (!checks.length) return undefined;
  if (checks.some((check) => check.state === 'failure')) return 'failure';
  if (checks.some((check) => check.state === 'pending')) return 'pending';
  return 'success';
}
