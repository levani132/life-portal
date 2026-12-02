'use client';

import { useParams, usePathname } from 'next/navigation';
import { NATIVE_BUILD, TEMPLATE_PARAM } from './native-build';

/**
 * LP-130: a page's id from its address. On the web this is just `useParams()`. In the native app
 * every `/posts/<id>` is served by the one template built as `/posts/_`, so the router's own
 * params say `_` and the id is read from the address instead: the segment at `index` (0-based,
 * after the leading slash). A portal's `/@ana` form counts as `/u/ana`.
 */
export function usePathParam(name: string, index: number): string {
  const params = useParams<Record<string, string>>();
  const pathname = usePathname();
  const routed = params?.[name];
  if (!NATIVE_BUILD || (routed && routed !== TEMPLATE_PARAM)) return routed ?? '';
  return paramFromPath(pathname ?? '', index);
}

export function paramFromPath(pathname: string, index: number): string {
  const segments = pathname.split('/').filter(Boolean);
  // `/@ana` is `/u/ana` (spec 046's rewrite, which a native bundle has no server to do).
  if (segments[0]?.startsWith('@')) segments.splice(0, 1, 'u', segments[0].slice(1));
  return decodeURIComponent(segments[index] ?? '');
}
