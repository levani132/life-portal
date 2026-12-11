'use client';

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { useAuth } from '../lib/auth-context';
import { consentApplies, marketingAllowed, onConsentChange, onMarketingConsent } from '../lib/consent';
import { api } from '../lib/api';
import { clearTrybe, loadTrybePixel, rememberTrybeClick, signedInClickToReport, trybeLoaded, trybePixelPath } from '../lib/trybe';

/**
 * LP-287 (spec 062): loads Trybe's pixel on the public pages, signed out, with marketing consent,
 * never in the native apps. Mounted once, by the root layout. Renders nothing.
 *
 * A script cannot be unloaded, so the page is reloaded when it must stop: consent withdrawn, or
 * the visitor moved on to a screen of the signed-in app (after `/join`'s own welcome). The reload
 * waits a moment so the sign-in's own requests finish first.
 *
 * LP-333: signed in, it also reports a creator link's click to the API (no pixel is loaded).
 */
export function TrybePixel() {
  const pathname = usePathname() ?? '/';
  const { user, loading } = useAuth();
  const allowedHere = trybePixelPath(pathname) && (!user || pathname.replace(/\/+$/, '') === '/join');

  // Consent withdrawn: the cookies go now, and a loaded pixel stops with a reload.
  useEffect(() => {
    if (!consentApplies()) return undefined;
    if (!marketingAllowed()) clearTrybe();
    return onConsentChange((consent) => {
      if (consent?.marketing) return;
      clearTrybe();
      if (trybeLoaded()) window.location.reload();
    });
  }, []);

  // Load on a public page, signed out (a signed-in visitor on `/join` is not tracked either).
  useEffect(() => {
    if (loading || user || !trybePixelPath(pathname)) return undefined;
    // LP-331: on `/join?trybe=<code>`, the link's code and the visit's time are kept for sign-up.
    return onMarketingConsent(() => {
      loadTrybePixel();
      rememberTrybeClick();
    });
  }, [loading, user, pathname]);

  // LP-333: signed in, a page opened from a creator link (`?trybe=<code>`) is reported once, with
  // marketing consent, so the creator's Manual Bonus never pays what Trybe credits after it.
  useEffect(() => {
    if (loading || !user) return undefined;
    return onMarketingConsent(() => {
      const click = signedInClickToReport();
      if (click) void api.post('/creators/click', { code: click.code, clickedAt: click.at }).catch(() => undefined);
    });
  }, [loading, user, pathname]);

  // Left the public pages (or signed in) with the pixel loaded: reload, which leaves it behind.
  useEffect(() => {
    if (loading || allowedHere || !trybeLoaded()) return undefined;
    const timer = window.setTimeout(() => window.location.reload(), 800);
    return () => window.clearTimeout(timer);
  }, [loading, allowedHere]);

  return null;
}
