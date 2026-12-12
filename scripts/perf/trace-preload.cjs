/* eslint-disable prefer-rest-params -- it wraps functions it does not own and must pass `arguments` on untouched */
/**
 * LP-357: a per-request trace of every MongoDB operation, without touching app code.
 *
 * Preload it into the API process (or a jest worker, see `jest.trace.config.cjs`):
 *
 *   LP_PERF_TRACE=/path/trace.ndjson node --enable-source-maps -r ./scripts/perf/trace-preload.cjs dist/apps/api/main.js
 *
 * It writes one JSON line per HTTP request to LP_PERF_TRACE:
 *
 *   { at, method, url, route, status, ms, cpuMs, overlap, bytes, queries, late, tag, ops: [{ c, m, t, q, src }] }
 *
 * - `queries` counts exactly what `apps/api/src/app/request-timing.ts` counts: one per call of
 *   Mongoose's debug hook, while the response is not yet finished. `late` are operations the
 *   request started that ran after the response ended (fire-and-forget work).
 * - `ops[].c` collection, `.m` method, `.t` ms since the request began, `.q` the filter's shape
 *   (keys only, never values), `.src` the first frames of the stack that are app code.
 * - `tag` is the request's `x-perf-tag` header, so a measuring script can name what it sent.
 * - `cpuMs` is the CPU time the whole process used between the request's start and its end
 *   (user + system). It is the request's own cost only when `overlap` is 0, that is when no other
 *   request was in flight at any moment of it: send requests one at a time to read it.
 * - `enc` and `cc` are the response's Content-Encoding and Cache-Control, when it has them.
 *
 * How it works: `http.Server.prototype.emit('request')` is wrapped to run each request inside an
 * AsyncLocalStorage context, and `mongoose.set('debug', fn)` is wrapped so the app's own counter
 * keeps working while this one records the detail. Local measurement only: it holds query shapes
 * in memory per request and must never be loaded in production.
 */
const { AsyncLocalStorage } = require('node:async_hooks');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const out = process.env.LP_PERF_TRACE;
if (!out) throw new Error('LP_PERF_TRACE must name the file to write the trace to.');
const withStacks = process.env.LP_PERF_STACKS !== '0';
const root = path.resolve(__dirname, '..', '..');
fs.mkdirSync(path.dirname(out), { recursive: true });
// Under jest every test file has its own module registry but shares Node's core modules, so the
// state that must be one per process (the context store, the patch on http) lives on `http`.
const shared = http.__lpPerf ?? (http.__lpPerf = { als: new AsyncLocalStorage(), pending: new Set(), patched: false, inFlight: new Set() });
const als = shared.als;
const append = (line) => fs.appendFileSync(out, JSON.stringify(line) + '\n');
Error.stackTraceLimit = Math.max(Error.stackTraceLimit || 10, 60);

/** Keys only: `{ userId, day: { $gte, $lte } }` → `{userId,day:{$gte,$lte}}`. Values never leave the process. */
function shape(value, depth = 0) {
  if (value === null || typeof value !== 'object' || depth > 4) return '';
  if (Array.isArray(value)) {
    const first = value.find((item) => item && typeof item === 'object' && !isLeaf(item));
    return `[${value.length}${first ? ':' + shape(first, depth + 1) : ''}]`;
  }
  if (isLeaf(value)) return '';
  return (
    '{' +
    Object.keys(value)
      .map((key) => {
        const inner = shape(value[key], depth + 1);
        return inner && inner !== '{}' ? `${key}:${inner}` : key;
      })
      .join(',') +
    '}'
  );
}
function isLeaf(value) {
  const name = value?.constructor?.name;
  return value instanceof Date || value instanceof RegExp || Buffer.isBuffer(value) || name === 'ObjectId' || name === 'Decimal128' || name === 'Binary';
}

/** The app frames of a stack, innermost first: `apps/api/src/posts/posts.service.ts:412 PostsService.feed`. */
function appFrames(stack) {
  const frames = [];
  for (const line of String(stack).split('\n').slice(1)) {
    if (line.includes('scripts/perf') || line.includes('node_modules') || line.includes('node:')) continue;
    const where = /\(?([^()\s]+):(\d+):\d+\)?$/.exec(line.trim());
    if (!where) continue;
    // The production bundle's source map names files `webpack:///src/x.ts` (relative to apps/api)
    // and `webpack:///../../libs/shared/...`; ts-jest and tsx give absolute paths.
    let file = where[1].replace(/^file:\/\//, '');
    if (file.startsWith('webpack://')) {
      file = file.replace(/^webpack:\/\/[^/]*\//, '');
      file = file.startsWith('src/') ? `apps/api/${file}` : file.replace(/^(\.\.\/)+/, '');
    } else if (path.isAbsolute(file)) {
      file = path.relative(root, file);
    }
    if (!/^(apps\/api\/src|libs\/shared|integration)\//.test(file)) continue;
    const fn = /at (?:async )?([^\s(]+) \(/.exec(line)?.[1] ?? '';
    frames.push(`${file}:${where[2]}${fn ? ' ' + fn : ''}`);
    if (frames.length === 6) break;
  }
  return frames;
}

function record(collection, method, args) {
  const ctx = als.getStore();
  if (!ctx) return;
  const op = { c: collection, m: method, t: Math.round(Number(process.hrtime.bigint() - ctx.started) / 1e6) };
  const first = args[0];
  if (method === 'aggregate' && Array.isArray(first)) op.q = first.map((stage) => Object.keys(stage ?? {})[0] + (stage?.$match ? shape(stage.$match) : '')).join('>');
  else if (method === 'bulkWrite' && Array.isArray(first)) op.q = `[${first.length} ops: ${[...new Set(first.map((item) => Object.keys(item ?? {})[0]))].join(',')}]`;
  else if (method === 'insertMany' && Array.isArray(first)) op.q = `[${first.length} docs]`;
  else if (method === 'insertOne') op.q = '';
  else op.q = shape(first);
  const options = args[args.length - 1];
  if (options && typeof options === 'object' && !Array.isArray(options)) {
    const extra = [];
    if (options.sort && Object.keys(options.sort).length) extra.push(`sort${shape(options.sort)}`);
    if (options.limit) extra.push(`limit=${options.limit}`);
    if (options.skip) extra.push(`skip=${options.skip}`);
    if (options.projection && Object.keys(options.projection).length) extra.push(`proj${shape(options.projection)}`);
    if (options.upsert) extra.push('upsert');
    if (extra.length) op.o = extra.join(' ');
  }
  if (withStacks) {
    const stack = new Error().stack;
    op.src = appFrames(stack);
    if (process.env.LP_PERF_RAWSTACK && (shared.raw = (shared.raw ?? 0) + 1) <= 3) console.error('[perf-trace] raw stack\n' + stack);
  }
  if (ctx.finished) ctx.late.push(op);
  else ctx.ops.push(op);
}

// The app calls `mongoose.set('debug', fn)` once (request-timing.ts). Keep its function and add ours.
function hook(mongoose) {
  if (mongoose.__lpPerfHooked) return;
  mongoose.__lpPerfHooked = true;
  const set = mongoose.set.bind(mongoose);
  const wrap = (theirs) =>
    function debug(collection, method, ...args) {
      try {
        record(collection, method, args);
      } catch {
        /* a measurement must not break the request */
      }
      if (typeof theirs === 'function') return theirs.call(this, collection, method, ...args);
      return undefined;
    };
  mongoose.set = (key, value, ...rest) => (key === 'debug' ? set('debug', wrap(value), ...rest) : set(key, value, ...rest));
  set('debug', wrap(undefined));
}
try {
  hook(require(require.resolve('mongoose', { paths: [root] })));
} catch (error) {
  console.error('[perf-trace] could not hook mongoose:', error.message);
}

const emit = http.Server.prototype.emit;
if (!shared.patched) {
shared.patched = true;
http.Server.prototype.emit = function patched(event, req, res) {
  if (event !== 'request' || !req || !res || req.method === 'OPTIONS') return emit.apply(this, arguments);
  const ctx = { started: process.hrtime.bigint(), cpu: process.cpuUsage(), ops: [], late: [], finished: false, overlap: shared.inFlight.size };
  // Every request already running now overlaps this one, and this one overlaps them.
  for (const other of shared.inFlight) other.overlap += 1;
  shared.inFlight.add(ctx);
  res.on('close', () => shared.inFlight.delete(ctx));
  let bytes = 0;
  const write = res.write;
  const end = res.end;
  const size = (chunk, encoding) => (chunk == null || typeof chunk === 'function' ? 0 : Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(String(chunk), typeof encoding === 'string' ? encoding : 'utf8'));
  res.write = function (chunk, encoding) {
    bytes += size(chunk, encoding);
    return write.apply(this, arguments);
  };
  res.end = function (chunk, encoding) {
    bytes += size(chunk, encoding);
    return end.apply(this, arguments);
  };
  res.on('finish', () => {
    ctx.finished = true;
    shared.inFlight.delete(ctx);
    const ms = Number(process.hrtime.bigint() - ctx.started) / 1e6;
    const cpu = process.cpuUsage(ctx.cpu);
    const matched = req.route && typeof req.route.path === 'string' ? `${req.baseUrl ?? ''}${req.route.path}` : undefined;
    const line = {
      at: new Date().toISOString(),
      method: req.method,
      url: String(req.originalUrl ?? req.url).split('?')[0],
      route: matched,
      status: res.statusCode,
      ms: Math.round(ms * 10) / 10,
      cpuMs: Math.round((cpu.user + cpu.system) / 100) / 10,
      overlap: ctx.overlap,
      bytes,
      enc: res.getHeader('content-encoding') || undefined,
      cc: res.getHeader('cache-control') || undefined,
      queries: ctx.ops.length,
      tag: req.headers['x-perf-tag'] || undefined,
      keyed: req.headers['idempotency-key'] ? true : undefined,
      ops: ctx.ops,
    };
    // Fire-and-forget work the request started: give it a moment, then write the line.
    const flush = () => {
      if (!shared.pending.delete(flush)) return;
      line.late = ctx.late.length;
      if (ctx.late.length) line.lateOps = ctx.late;
      append(line);
    };
    shared.pending.add(flush);
    setTimeout(flush, Number(process.env.LP_PERF_LATE_MS ?? 1500)).unref();
  });
  return als.run(ctx, () => emit.apply(this, arguments));
};

// Whatever is still waiting when the process ends is written then.
process.on('exit', () => {
  for (const flush of [...shared.pending]) {
    try {
      flush();
    } catch {
      /* closing */
    }
  }
});
}
