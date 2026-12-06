'use client';

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { visitPage } from '@life-portal/shared-domain';
import { request } from '../lib/api';
import { isNativeApp } from '../lib/native';

/** Pages already counted in this tab, so a re-render or a back-and-forth counts once per view. */
let landed = false;
let lastCounted: string | undefined;

/**
 * LP-45: counts a view of a public page (home, pricing, sign-in, sign-up, support, the legal
 * pages, a portal, a post) for Menu → Numbers. Sends only the page's name and, for the first page
 * of a visit, the referring site's host, which the server turns into a group (search, social…) and
 * forgets. No cookie, nothing stored on the device, nothing about who is looking. The app's own
 * screens and the native apps are never counted, nor automated browsers.
 */
export function VisitCounter() {
  const pathname = usePathname();
  useEffect(() => {
    const page = visitPage(pathname ?? '');
    if (!page || pathname === lastCounted || isNativeApp() || navigator.webdriver) return;
    lastCounted = pathname ?? undefined;
    let from: string | undefined;
    if (!landed) {
      try {
        from = document.referrer ? new URL(document.referrer).hostname : undefined;
      } catch {
        from = undefined;
      }
    }
    const body = { page, ...(from ? { from } : {}), ...(!landed ? { landing: true } : {}) };
    landed = true;
    void request('/public/visit', { method: 'POST', body, anonymous: true }).catch(() => undefined);
  }, [pathname]);
  return null;
}
