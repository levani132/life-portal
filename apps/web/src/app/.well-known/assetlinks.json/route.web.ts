import { assetLinks } from '../../../lib/app-links';

/** LP-141: Android App Links. The website only; the app's own bundle has no such file. */
export const dynamic = 'force-static';

export function GET() {
  return Response.json(assetLinks(), { headers: { 'Cache-Control': 'public, max-age=3600' } });
}
