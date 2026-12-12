import { NextResponse, type NextRequest } from 'next/server';
import type { CreatorBioTarget } from '@life-portal/shared-types';

/**
 * LP-355: a creator's bio link, `lifeportal.one/c/<name>`, on the website only (`.web.ts`: the
 * native build has no server, and `/c/` is not one of the app's links, so it always opens here).
 * A real 302, never cached: the API names the code of the creator's newest approved video
 * (`GET /public/creators/bio/:name`), and the visitor lands on `/join?trybe=<code>&via=bio`, so the
 * code is in `/join`'s address before Trybe's pixel and our sign-up read it. An unknown name, a
 * creator with no approved video or an API that does not answer: plain `/join`, never an error.
 * Campaign tags on the bio link ride along.
 */
export const dynamic = 'force-dynamic';

const NAME = /^[a-z0-9_]{3,30}$/;
const KEEP = ['utm_source', 'utm_medium', 'utm_campaign'];

async function codeFor(name: string): Promise<string | undefined> {
  const configured = process.env['API_INTERNAL_URL'] ?? process.env['NEXT_PUBLIC_API_URL'] ?? '';
  // A relative API URL only works in the browser; the server talks to the API directly.
  const base = /^https?:\/\//.test(configured) ? configured : 'http://127.0.0.1:3333/api';
  try {
    const response = await fetch(`${base}/public/creators/bio/${encodeURIComponent(name)}`, { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    if (!response.ok) return undefined;
    const body = (await response.json()) as CreatorBioTarget;
    return typeof body.code === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{3,31}$/.test(body.code) ? body.code : undefined;
  } catch {
    return undefined;
  }
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ name: string }> }) {
  const name = (await params).name.trim().toLowerCase();
  const code = NAME.test(name) ? await codeFor(name) : undefined;
  const target = new URL('/join', request.nextUrl.origin);
  if (code) {
    target.searchParams.set('trybe', code);
    target.searchParams.set('via', 'bio');
  }
  for (const key of KEEP) {
    const value = request.nextUrl.searchParams.get(key);
    if (value) target.searchParams.set(key, value.slice(0, 100));
  }
  return NextResponse.redirect(target, { status: 302, headers: { 'Cache-Control': 'no-store' } });
}
