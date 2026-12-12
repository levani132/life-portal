#!/usr/bin/env node
/**
 * LP-357: a TCP proxy that adds a fixed round-trip time, to see locally what a database that is
 * not next door costs: put it between the API and the local Mongo.
 *
 *   node scripts/perf/lag-proxy.mjs --listen 27045 --to 27041 --rtt 45
 *   LP_MONGO_PORT=27045 scripts/perf/api.sh lp-perf-1 tmp/perf-audit/measured/trace-lag45.ndjson
 *
 * Each direction is delayed by rtt/2, per chunk and in order, so one query costs one rtt more
 * and queries sent together still travel together: a request's time becomes its own work plus
 * rtt × (the number of round trips it makes one after another). It models distance only, not a
 * shared cluster's throttling.
 */
import net from 'node:net';

const flag = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 ? Number(process.argv[at + 1]) : fallback;
};
const LISTEN = flag('listen', 27045);
const TO = flag('to', 27041);
const HALF = flag('rtt', 45) / 2;

net
  .createServer((client) => {
    const upstream = net.connect(TO, '127.0.0.1');
    const pipe = (from, to) => {
      from.on('data', (chunk) => setTimeout(() => to.writable && to.write(chunk), HALF));
      from.on('end', () => setTimeout(() => to.end(), HALF));
      from.on('error', () => to.destroy());
    };
    pipe(client, upstream);
    pipe(upstream, client);
    client.setNoDelay(true);
    upstream.setNoDelay(true);
  })
  .listen(LISTEN, '127.0.0.1', () => console.log(`lag proxy :${LISTEN} → :${TO}, ${HALF * 2} ms per round trip`));
