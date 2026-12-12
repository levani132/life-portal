#!/usr/bin/env node
/**
 * LP-357: every HTTP route the API declares, read from the source (no app is started).
 *
 *   node scripts/perf/list-routes.mjs            # a table
 *   node scripts/perf/list-routes.mjs --json     # [{ id, method, path, file, line, controller, handler, guards }]
 *
 * The performance audit's coverage matrix (docs/performance/) is keyed by this list: a route
 * that is here and not in the matrix has not been audited. Spec files are skipped. Routes mounted
 * outside Nest (the MCP OAuth router in `mcp/oauth.service.ts`) are not decorators and are listed
 * by hand in the audit.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = join(root, 'apps', 'api', 'src');

function files(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...files(path));
    else if (name.endsWith('.ts') && !name.endsWith('.spec.ts')) out.push(path);
  }
  return out;
}

const VERB = /^\s*@(Get|Post|Put|Patch|Delete|All|Head|Options)\(\s*(?:(['"`])([^'"`]*)\2)?\s*\)?/;
const CONTROLLER = /^\s*@Controller\(\s*(?:(['"`])([^'"`]*)\1|\{[^}]*path:\s*(['"`])([^'"`]*)\3[^}]*\})?\s*\)/;
const HANDLER = /^\s*(?:public\s+|private\s+|protected\s+)?(?:async\s+)?([A-Za-z_$][\w$]*)\s*\(/;
const MARKER = /^\s*@(Public|TokenAuth|RequireModule|ForPages|AsPerson|HttpCode|Throttle|UseGuards|UseInterceptors|Header|Sse|Redirect)\(([^)]*)\)/;

const join2 = (...parts) => '/' + parts.flatMap((part) => String(part ?? '').split('/')).filter(Boolean).join('/');

const routes = [];
for (const file of files(src).sort()) {
  const lines = readFileSync(file, 'utf8').split('\n');
  if (!lines.some((line) => CONTROLLER.test(line))) continue;
  let prefix = '';
  let controller = '';
  let classMarkers = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const asController = CONTROLLER.exec(line);
    if (asController) {
      prefix = asController[2] ?? asController[4] ?? '';
      // Class-level markers sit on the lines just above and below `@Controller(...)`.
      const around = [];
      for (let j = i - 1; j >= 0 && /^\s*@/.test(lines[j]); j -= 1) around.push(lines[j]);
      let j = i + 1;
      for (; j < lines.length && /^\s*@/.test(lines[j]); j += 1) around.push(lines[j]);
      classMarkers = around.map((text) => MARKER.exec(text)).filter(Boolean).map((m) => `${m[1]}(${m[2].trim()})`);
      controller = /class\s+([A-Za-z_$][\w$]*)/.exec(lines.slice(i, j + 2).join(' '))?.[1] ?? '';
      continue;
    }
    const verb = VERB.exec(line);
    if (!verb) continue;
    // Method-level markers: the decorator lines around the verb, up to the handler's own line.
    const markers = [];
    for (let j = i - 1; j >= 0 && /^\s*@/.test(lines[j]) && !CONTROLLER.test(lines[j]); j -= 1) {
      const m = MARKER.exec(lines[j]);
      if (m) markers.push(`${m[1]}(${m[2].trim()})`);
    }
    let handler = '';
    // The handler may share the decorator's line (`@Get('x') list(...) {`).
    const sameLine = line.replace(VERB, '');
    const inline = /^\s*(?:@\w+\([^)]*\)\s*)*(?:async\s+)?([A-Za-z_$][\w$]*)\s*\(/.exec(sameLine);
    if (inline && !sameLine.trim().startsWith('@') ) handler = inline[1];
    if (!handler && inline) handler = inline[1];
    for (let j = i + 1; !handler && j < Math.min(lines.length, i + 12); j += 1) {
      const m = MARKER.exec(lines[j]);
      if (m) {
        markers.push(`${m[1]}(${m[2].trim()})`);
        // `@HttpCode(200) remove(...)` on one line.
        const rest = lines[j].replace(MARKER, '');
        const after = HANDLER.exec(rest);
        if (after) handler = after[1];
        continue;
      }
      if (/^\s*@/.test(lines[j])) continue;
      const found = HANDLER.exec(lines[j]);
      if (found) handler = found[1];
    }
    routes.push({
      method: verb[1].toUpperCase(),
      path: join2('api', prefix, verb[3] ?? ''),
      file: relative(root, file),
      line: i + 1,
      controller,
      handler,
      guards: [...new Set([...classMarkers, ...markers])],
    });
  }
}

routes.forEach((route, index) => {
  route.id = `R${String(index + 1).padStart(3, '0')}`;
});

if (process.argv.includes('--json')) {
  process.stdout.write(JSON.stringify(routes, null, 1) + '\n');
} else {
  for (const r of routes) console.log(`${r.id} ${r.method.padEnd(6)} ${r.path.padEnd(64)} ${r.file}:${r.line} ${r.controller}.${r.handler} ${r.guards.join(' ')}`);
  console.error(`${routes.length} routes in ${new Set(routes.map((r) => r.file)).size} files`);
}
