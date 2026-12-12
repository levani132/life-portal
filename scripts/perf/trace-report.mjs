#!/usr/bin/env node
/**
 * LP-357: reads a trace written by trace-preload.cjs.
 *
 *   node scripts/perf/trace-report.mjs <trace.ndjson>                    one row per tag + route
 *   node scripts/perf/trace-report.mjs <trace.ndjson> --tag ui:cold-home only lines whose tag starts so
 *   node scripts/perf/trace-report.mjs <trace.ndjson> --ops 'GET /api/social/me' [--nth 0] [--tag ...]
 *        the operations of one request of that route: grouped by collection, method, filter shape
 *        and the app code that asked, with how many times and when (ms since the request began)
 *   --md prints the table as markdown; --json prints rows as JSON.
 */
import { readFileSync } from 'node:fs';

const file = process.argv[2];
const flag = (name) => {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 ? process.argv[at + 1] ?? true : undefined;
};
const lines = readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
const tag = flag('tag');
const rows = lines.filter((line) => (tag ? String(line.tag ?? '').startsWith(tag) : true));
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] : 0;
};
const key = (line) => `${line.method} ${line.route ?? line.url}`;

const ops = flag('ops');
if (ops) {
  const matches = rows.filter((line) => key(line) === ops || `${line.method} ${line.url}` === ops);
  const pick = matches[Number(flag('nth') ?? 0)];
  if (!pick) {
    console.error(`no request "${ops}" in the trace (${matches.length} matches)`);
    process.exit(1);
  }
  console.log(`${key(pick)} status=${pick.status} ${pick.ms}ms cpu=${pick.cpuMs}ms overlap=${pick.overlap} bytes=${pick.bytes} queries=${pick.queries} late=${pick.late} tag=${pick.tag ?? ''}  (${matches.length} such requests in the trace)`);
  const groups = new Map();
  for (const op of [...pick.ops, ...(pick.lateOps ?? []).map((late) => ({ ...late, late: true }))]) {
    const id = `${op.late ? 'LATE ' : ''}${op.c}.${op.m} ${op.q ?? ''}${op.o ? ' ' + op.o : ''} @ ${(op.src ?? []).slice(0, 3).join(' < ')}`;
    const group = groups.get(id) ?? groups.set(id, { n: 0, at: [] }).get(id);
    group.n += 1;
    group.at.push(op.t);
  }
  for (const [id, group] of groups) console.log(`${String(group.n).padStart(4)}x  t=${group.at.slice(0, 6).join(',')}${group.at.length > 6 ? ',…' + group.at[group.at.length - 1] : ''}  ${id}`);
  process.exit(0);
}

const table = new Map();
for (const line of rows) {
  const id = `${line.tag ?? ''}\t${key(line)}`;
  const row = table.get(id) ?? table.set(id, { tag: line.tag ?? '', route: key(line), n: 0, status: new Set(), queries: [], late: [], ms: [], cpu: [], bytes: [] }).get(id);
  row.n += 1;
  row.status.add(line.status);
  row.queries.push(line.queries);
  row.late.push(line.late ?? 0);
  row.ms.push(line.ms);
  if (line.overlap === 0) row.cpu.push(line.cpuMs);
  row.bytes.push(line.bytes);
}
const out = [...table.values()].map((row) => ({
  tag: row.tag, route: row.route, n: row.n, status: [...row.status].join('/'),
  queries: Math.min(...row.queries) === Math.max(...row.queries) ? String(row.queries[0]) : `${Math.min(...row.queries)}–${Math.max(...row.queries)}`,
  late: Math.max(...row.late), ms: median(row.ms), cpuMs: row.cpu.length ? median(row.cpu) : '', bytes: median(row.bytes), maxBytes: Math.max(...row.bytes),
}));
if (flag('json')) console.log(JSON.stringify(out, null, 1));
else if (flag('md')) {
  console.log('| Tag | Request | n | Status | Queries | Late | ms (median) | CPU ms (solo) | Bytes (median) | Bytes (max) |\n|---|---|---|---|---|---|---|---|---|---|');
  for (const row of out) console.log(`| ${row.tag} | \`${row.route}\` | ${row.n} | ${row.status} | ${row.queries} | ${row.late} | ${row.ms} | ${row.cpuMs} | ${row.bytes} | ${row.maxBytes} |`);
} else {
  for (const row of out) console.log([row.tag.padEnd(18), row.route.padEnd(58), `n=${row.n}`.padEnd(6), `st=${row.status}`.padEnd(8), `q=${row.queries}`.padEnd(10), `late=${row.late}`.padEnd(8), `ms=${row.ms}`.padEnd(10), `cpu=${row.cpuMs}`.padEnd(10), `bytes=${row.bytes}`].join(' '));
}
