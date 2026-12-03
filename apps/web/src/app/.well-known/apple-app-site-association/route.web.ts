import { appleAppSiteAssociation } from '../../../lib/app-links';

/** LP-141: iOS universal links. Served as JSON with no extension, as Apple fetches it. */
export const dynamic = 'force-static';

export function GET() {
  return Response.json(appleAppSiteAssociation(), { headers: { 'Cache-Control': 'public, max-age=3600' } });
}
