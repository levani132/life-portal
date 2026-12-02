/**
 * LP-130: which file of the native bundle answers an address. The bundle is plain files
 * (`/login.html`, `/posts/_.html`, `/posts/_.txt`, …), but the app navigates to `/login` and
 * `/posts/66a1…`. The native file servers apply this rule; THIS IS THE REFERENCE, copied by
 * `apps/mobile/ios/App/App/BundleRouter.swift` and
 * `apps/mobile/android/app/src/main/java/one/lifeportal/app/BundleRoutes.java`: change all three
 * together (the test below pins the behaviour).
 *
 * 1. A path naming a file (it has an extension) is that file; an address is `<path>.html`, then
 *    `<path>/index.html`. `/` is `/index.html`.
 * 2. `/@name…` is `/u/name…` (the website does that with a rewrite).
 * 3. Otherwise one segment at a time, left to right, is replaced by `_`, the template every page
 *    with an id in its address is built as, keeping a `.txt` / `.html` on the last segment (Next's
 *    data files for client navigation: `/posts/66a1.txt` → `/posts/_.txt`).
 * 4. Nothing matches: `/index.html`.
 */
export function resolveBundlePath(path: string, exists: (file: string) => boolean): string {
  let clean = path.split('?')[0].split('#')[0];
  if (clean.length > 1 && clean.endsWith('/')) clean = clean.slice(0, -1);
  if (clean === '' || clean === '/') return '/index.html';
  const direct = firstExisting(clean, exists);
  if (direct) return direct;

  let segments = clean.split('/');
  if (segments[1]?.startsWith('@') && segments[1].length > 1) segments = ['', 'u', segments[1].slice(1), ...segments.slice(2)];
  const aliased = segments.join('/');
  if (aliased !== clean) {
    const found = firstExisting(aliased, exists);
    if (found) return found;
  }
  for (let index = 1; index < segments.length; index += 1) {
    const last = index === segments.length - 1;
    const segment = segments[index];
    const kept = last ? (segment.endsWith('.txt') ? '.txt' : segment.endsWith('.html') ? '.html' : '') : '';
    const candidate = [...segments.slice(0, index), `_${kept}`, ...segments.slice(index + 1)].join('/');
    const found = firstExisting(candidate, exists);
    if (found) return found;
  }
  return '/index.html';
}

function firstExisting(path: string, exists: (file: string) => boolean): string | null {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const candidates = name.includes('.') ? [path] : [`${path}.html`, `${path}/index.html`];
  return candidates.find((candidate) => exists(candidate)) ?? null;
}
