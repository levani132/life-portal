'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { NATIVE_BUILD } from '../lib/native-build';

/** This build's id, baked in at build time (`next.config.js`). */
const BUILD = process.env.NEXT_PUBLIC_BUILD_ID ?? 'dev';
const CHECK_EVERY_MS = 5 * 60 * 1000;
/** Away at least this long counts as coming back to the app (not a trip to the photo picker). */
const AWAY_MS = 10 * 60 * 1000;

const typing = () => {
  const el = document.activeElement as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
};

/**
 * LP-128: an installed app stays open for days while new versions are deployed. The open copy
 * then asks for the build files of screens it has not opened yet under their old names; the new
 * deployment has none, Next.js cannot load the screen, and the tap does nothing (the tabs, already
 * loaded, still work). So the live version is checked when the app comes back to the screen and
 * every few minutes; once it differs:
 *
 * - coming back to the app after ten minutes away reloads it, unless something is being typed
 *   (a shorter absence can be the camera or the photo picker, mid-way through a screen);
 * - the next tap on a link loads that page in full, which brings the new version;
 * - a build file that fails to load reloads the page.
 *
 * Renders nothing. Does nothing in development, where there is one build.
 */
export function VersionGuard() {
  useEffect(() => {
    // LP-130: the native app carries its copy and replaces it whole (`lib/live-update.ts`).
    if (BUILD === 'dev' || NATIVE_BUILD) return;
    let stale = false;
    const check = async () => {
      if (stale || document.visibilityState !== 'visible') return;
      try {
        const response = await fetch('/app-version', { cache: 'no-store' });
        if (!response.ok) return;
        const { build } = (await response.json()) as { build?: string };
        if (build && build !== 'dev' && build !== BUILD) stale = true;
      } catch {
        // Offline: nothing to compare with.
      }
    };
    let hiddenAt = 0;
    const onVisible = () => {
      if (document.visibilityState !== 'visible') {
        hiddenAt = Date.now();
        return;
      }
      const away = hiddenAt > 0 && Date.now() - hiddenAt > AWAY_MS;
      void check().then(() => {
        if (stale && away && !typing()) window.location.reload();
      });
    };
    const onClick = (event: MouseEvent) => {
      if (!stale || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!link || (link.target && link.target !== '_self') || link.hasAttribute('download')) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      event.preventDefault();
      event.stopPropagation();
      window.location.assign(url.href);
    };
    const chunkFailed = (reason: unknown) => {
      const text = reason instanceof Error ? `${reason.name} ${reason.message}` : String(reason ?? '');
      if (/ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed/i.test(text)) {
        window.location.reload();
      }
    };
    const onError = (event: ErrorEvent) => chunkFailed(event.error ?? event.message);
    const onRejection = (event: PromiseRejectionEvent) => chunkFailed(event.reason);

    void check();
    const timer = window.setInterval(() => void check(), CHECK_EVERY_MS);
    document.addEventListener('visibilitychange', onVisible);
    document.addEventListener('click', onClick, true);
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, []);
  return null;
}

/** How long a tapped link may take before it is loaded in full instead. */
const LINK_PATIENCE_MS = 6000;
/** How long after the back gesture the page on screen must match the address. */
const BACK_PATIENCE_MS = 1200;

/** One spelling per page: `/@name` is served by `/u/name` (a rewrite), and a trailing slash is the same page. */
const samePath = (path: string) => (path.replace(/\/+$/, '') || '/').replace(/^\/@/, '/u/');
const here = () => `${window.location.pathname.replace(/\/+$/, '') || '/'}${window.location.search}`;

/**
 * LP-128: a navigation that silently does nothing must not leave the app stuck. Two cases are
 * caught, whatever their cause (iOS's back swipe, a desynced router, a build file that failed):
 *
 * - after the back gesture (`popstate`), the page Next.js shows must match the address within a
 *   moment; if it does not, that address is loaded in full;
 * - after a tap on a link inside the app, the address must have moved within a few seconds; if
 *   not, the link is loaded in full.
 */
export function NavigationWatch() {
  const pathname = usePathname();
  const shown = useRef(pathname);
  shown.current = pathname;
  useEffect(() => {
    let linkTimer = 0;
    let backTimer = 0;
    const onClick = (event: MouseEvent) => {
      // A link whose click the app cancelled (a portal widget opening its folder, a card in edit
      // mode) is not a navigation: loading it in full would leave the folder for the link's page.
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!link || (link.target && link.target !== '_self') || link.hasAttribute('download')) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      const target = `${url.pathname.replace(/\/+$/, '') || '/'}${url.search}`;
      if (target === here()) return;
      window.clearTimeout(linkTimer);
      linkTimer = window.setTimeout(() => {
        if (here() !== target) window.location.assign(url.href);
      }, LINK_PATIENCE_MS);
    };
    const onPop = () => {
      window.clearTimeout(linkTimer);
      window.clearTimeout(backTimer);
      backTimer = window.setTimeout(() => {
        if (samePath(window.location.pathname) !== samePath(shown.current ?? '/')) window.location.reload();
      }, BACK_PATIENCE_MS);
    };
    // Bubble phase: a click the app handled itself (a menu, a dialog) has already run.
    document.addEventListener('click', onClick);
    window.addEventListener('popstate', onPop);
    return () => {
      window.clearTimeout(linkTimer);
      window.clearTimeout(backTimer);
      document.removeEventListener('click', onClick);
      window.removeEventListener('popstate', onPop);
    };
  }, []);
  return null;
}
