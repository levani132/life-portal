/**
 * LP-128: which deployment is live, for `VersionGuard`. A build bakes its own id in; this route,
 * built with the same code, answers with the live one. Never cached anywhere.
 */
export const dynamic = 'force-dynamic';

export function GET() {
  return Response.json({ build: process.env.NEXT_PUBLIC_BUILD_ID ?? 'dev' }, { headers: { 'Cache-Control': 'no-store' } });
}
