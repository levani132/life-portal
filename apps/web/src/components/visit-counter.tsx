'use client';

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { arrivalFrom, visitPage } from '@life-portal/shared-domain';
import type { Arrival } from '@life-portal/shared-types';
import { request } from '../lib/api';
import { isNativeApp } from '../lib/native';

/** Pages already counted in this tab, so a re-render or a back-and-forth counts once per view. */
let landed = false;
/**
 * Spec 059: where this visit came from (the first public page's referrer group and campaign tags),
 * held in memory for this tab only (nothing is stored on the device). Sent once with a new account.
 */
let arrival: Arrival | undefined;
let arrivalSent = false;

const HELD = 'lp.arrival';

/**
 * Before leaving for Google or Apple to sign in, the arrival is held in this tab's session storage
 * (gone when the tab closes, and read back and removed on return), since the page reloads.
 */
export function holdArrival(): void {
  if (!arrival) return;
  try {
    window.sessionStorage.setItem(HELD, JSON.stringify(arrival));
  } catch {
    /* not kept: the account just has no arrival */
  }
}

/** The visit's arrival, once: a sign-in sends it, and the server keeps it only for a new account. */
export function takeArrival(): Arrival | undefined {
  if (arrivalSent) return undefined;
  arrivalSent = true;
  try {
    const held = window.sessionStorage.getItem(HELD);
    window.sessionStorage.removeItem(HELD);
    if (!arrival && held) arrival = JSON.parse(held) as Arrival;
  } catch {
    /* nothing held */
  }
  return arrival;
}
let lastCounted: string | undefined;

/**
 * LP-45: counts a view of a public page (home, pricing, sign-in, sign-up, support, the legal
 * pages, a portal, a post) for Menu → Numbers. Sends only the page's name and, for the first page
 * of a visit, the referring site's host, which the server turns into a group (search, social…) and
 * forgets; on `/join`, the creator link's code (LP-332). No cookie, nothing stored on the device,
 * nothing about who is looking. The app's own
 * screens and the native apps are never counted, nor automated browsers.
 */
export function VisitCounter() {
  const pathname = usePathname();
  useEffect(() => {
    const page = visitPage(pathname ?? '');
    if (!page || pathname === lastCounted || isNativeApp() || navigator.webdriver) return;
    lastCounted = pathname ?? undefined;
    let from: string | undefined;
    let tags: { source?: string; medium?: string; campaign?: string } = {};
    if (!landed) {
      try {
        from = document.referrer ? new URL(document.referrer).hostname : undefined;
      } catch {
        from = undefined;
      }
      arrival = arrivalFrom(window.location.search, from, [window.location.hostname.replace(/^www\./, '')]);
      tags = { source: arrival.source, medium: arrival.medium, campaign: arrival.campaign };
    }
    // LP-332: on `/join`, the creator link's code, counted per day and code only (no person).
    const trybe = page === 'join' ? new URLSearchParams(window.location.search).get('trybe')?.trim().slice(0, 40) : undefined;
    // LP-355: opened through a creator's bio link (`/c/<name>`), counted apart too.
    const bio = !!trybe && new URLSearchParams(window.location.search).get('via') === 'bio';
    const body = {
      page,
      ...(trybe ? { trybe } : {}),
      ...(bio ? { via: 'bio' } : {}),
      ...(from ? { from } : {}),
      ...(!landed ? { landing: true } : {}),
      ...Object.fromEntries(Object.entries(tags).filter(([, value]) => value)),
    };
    landed = true;
    void request('/public/visit', { method: 'POST', body, anonymous: true }).catch(() => undefined);
  }, [pathname]);
  return null;
}
