#!/usr/bin/env node
/**
 * LP-357: per-route statistics from the API's `[Timing]` lines (`apps/api/src/app/request-timing.ts`).
 *
 *   node scripts/perf/timing-stats.mjs <file> [<file> ...]            # per-route table
 *   node scripts/perf/timing-stats.mjs --bursts <file>                # the worst 10-second windows
 *   node scripts/perf/timing-stats.mjs --json <file>                  # the table as JSON
 *
 * A file holds one request per line, in either form:
 *
 *   2026-12-12T05:12:12.069Z GET /api/posts/explore 3946 109 200      (compact: time method route ms queries status)
 *   ... [Timing] slow GET /api/posts/explore 3946ms queries=109 status=200   (a raw log line; a leading ISO time is used if present)
 *
 * In production only requests over SLOW_REQUEST_MS (400 by default) are logged, so medians from
 * production lines are medians *of the slow ones*; with SLOW_REQUEST_MS=0 every request is logged.
 */
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const flags = new Set(args.filter((arg) => arg.startsWith('--')));
const files = args.filter((arg) => !arg.startsWith('--'));
if (!files.length) {
  console.error('usage: timing-stats.mjs [--bursts|--json] <file> [<file> ...]');
  process.exit(2);
}

// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;]*m/g;
const RAW = /slow\s+([A-Z]+)\s+(\S+)\s+(\d+)ms\s+queries=(\d+)\s+status=(\d+)/;
const COMPACT = /^(\S+)\s+([A-Z]+)\s+(\S+)\s+(\d+)\s+(\d+)\s+(\d+)\s*$/;
const ISO = /(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)/;

const rows = [];
const seen = new Set();
for (const file of files) {
  for (const rawLine of readFileSync(file, 'utf8').split('\n')) {
    const line = rawLine.replace(ANSI, '').trim();
    if (!line) continue;
    let row;
    const compact = COMPACT.exec(line);
    if (compact) {
      row = { at: compact[1], method: compact[2], route: compact[3], ms: Number(compact[4]), queries: Number(compact[5]), status: Number(compact[6]) };
    } else {
      const raw = RAW.exec(line);
      if (!raw) continue;
      row = { at: ISO.exec(line)?.[1] ?? '', method: raw[1], route: raw[2], ms: Number(raw[3]), queries: Number(raw[4]), status: Number(raw[5]) };
    }
    // The same line can be fetched twice when paging; keep one.
    const key = `${row.at} ${row.method} ${row.route} ${row.ms} ${row.queries} ${row.status}`;
    if (row.at && seen.has(key)) continue;
    seen.add(key);
    rows.push(row);
  }
}

const quantile = (sorted, q) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * (sorted.length - 1) + 0.5))] : 0);
const stats = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return { min: sorted[0] ?? 0, p50: quantile(sorted, 0.5), p90: quantile(sorted, 0.9), max: sorted[sorted.length - 1] ?? 0 };
};

if (flags.has('--bursts')) {
  const timed = rows.filter((row) => row.at).map((row) => ({ ...row, t: Date.parse(row.at) })).filter((row) => Number.isFinite(row.t)).sort((a, b) => a.t - b.t);
  const windows = [];
  for (let i = 0; i < timed.length; i += 1) {
    const start = timed[i].t;
    const inside = [];
    for (let j = i; j < timed.length && timed[j].t - start < 10_000; j += 1) inside.push(timed[j]);
    windows.push({ start, inside });
  }
  windows.sort((a, b) => b.inside.length - a.inside.length || b.inside.reduce((s, r) => s + r.ms, 0) - a.inside.reduce((s, r) => s + r.ms, 0));
  const picked = [];
  for (const window of windows) {
    if (picked.some((other) => Math.abs(other.start - window.start) < 10_000)) continue;
    picked.push(window);
    if (picked.length === 10) break;
  }
  console.log('Worst 10-second windows (by slow requests that ended in them):');
  for (const window of picked) {
    const totalMs = window.inside.reduce((sum, row) => sum + row.ms, 0);
    const totalQueries = window.inside.reduce((sum, row) => sum + row.queries, 0);
    console.log(`\n${new Date(window.start).toISOString()}  requests=${window.inside.length}  summed time=${totalMs}ms  queries=${totalQueries}  longest=${Math.max(...window.inside.map((row) => row.ms))}ms`);
    for (const row of [...window.inside].sort((a, b) => b.ms - a.ms)) console.log(`   ${String(row.ms).padStart(6)}ms q=${String(row.queries).padStart(3)} ${row.status} ${row.method} ${row.route}`);
  }
  process.exit(0);
}

const byRoute = new Map();
for (const row of rows) {
  const key = `${row.method} ${row.route}`;
  if (!byRoute.has(key)) byRoute.set(key, []);
  byRoute.get(key).push(row);
}

const table = [...byRoute.entries()]
  .map(([route, list]) => {
    const queries = stats(list.map((row) => row.queries));
    const ms = stats(list.map((row) => row.ms));
    const perQuery = stats(list.filter((row) => row.queries > 0).map((row) => Math.round(row.ms / row.queries)));
    const statuses = [...new Set(list.map((row) => row.status))].sort().join('/');
    const days = list.map((row) => row.at.slice(0, 10)).filter(Boolean).sort();
    return { route, n: list.length, queries, ms, msPerQuery: perQuery.p50, statuses, from: days[0] ?? '', to: days[days.length - 1] ?? '' };
  })
  .sort((a, b) => b.queries.max - a.queries.max || b.ms.max - a.ms.max);

if (flags.has('--json')) {
  process.stdout.write(JSON.stringify(table, null, 1) + '\n');
  process.exit(0);
}

const pad = (value, width) => String(value).padStart(width);
console.log(`${rows.length} requests, ${table.length} routes`);
console.log(`${'route'.padEnd(58)} ${pad('n', 4)}  queries min/p50/p90/max        ms min/p50/p90/max   ms/q  status  days`);
for (const row of table) {
  const q = `${pad(row.queries.min, 4)}/${pad(row.queries.p50, 4)}/${pad(row.queries.p90, 4)}/${pad(row.queries.max, 4)}`;
  const ms = `${pad(row.ms.min, 6)}/${pad(row.ms.p50, 6)}/${pad(row.ms.p90, 6)}/${pad(row.ms.max, 6)}`;
  console.log(`${row.route.padEnd(58)} ${pad(row.n, 4)}  ${q}   ${ms}  ${pad(row.msPerQuery, 5)}  ${row.statuses.padEnd(7)} ${row.from}..${row.to}`);
}
