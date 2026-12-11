'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../lib/auth-context';
import { consentApplies, consentPath, getConsent, onConsentChange, onConsentOpen, openConsentSettings, setConsent, type Consent } from '../lib/consent';
import { NATIVE_BUILD } from '../lib/native-build';

/**
 * LP-290 (spec 061): the cookie choice on the public website pages, signed out only, never in the
 * native apps. Two equal buttons, nothing pre-ticked. Not a modal: the page stays usable, and a
 * spacer as tall as the bar is added under the page so nothing (the sign-up button included) is
 * left beneath it. Mounted once, by the root layout, outside every glass card and tab.
 */
export function ConsentBanner() {
  const pathname = usePathname();
  const { user, loading } = useAuth();
  // Read after mount: storage and the native marks exist only in the browser.
  const [state, setState] = useState<{ applies: boolean; consent: Consent | null } | null>(null);
  const [reopened, setReopened] = useState(false);
  const bar = useRef<HTMLElement>(null);
  const [height, setHeight] = useState(0);

  useEffect(() => {
    const applies = consentApplies();
    setState({ applies, consent: getConsent() });
    if (!applies) return undefined;
    const stopChange = onConsentChange((consent) => setState({ applies, consent }));
    const stopOpen = onConsentOpen(() => setReopened(true));
    return () => {
      stopChange();
      stopOpen();
    };
  }, []);

  const show = !!state?.applies && (reopened || (!state.consent && consentPath(pathname) && !loading && !user));

  useEffect(() => {
    const element = bar.current;
    if (!show || !element) return undefined;
    const measure = () => setHeight(element.offsetHeight);
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [show]);

  if (!show) return null;

  const choose = (marketing: boolean) => {
    setConsent(marketing);
    setReopened(false);
  };

  return (
    <>
      <div aria-hidden style={{ height }} />
      <section
        ref={bar}
        role="region"
        aria-label="Cookie choice"
        className="fixed inset-x-0 bottom-0 z-[55] border-t border-border bg-surface px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 desk:left-auto desk:bottom-4 desk:right-4 desk:max-w-md desk:rounded-xl desk:border desk:p-4"
      >
        <p className="text-sm leading-relaxed text-ink-muted">
          We use necessary storage to run the site. With your permission we also set a marketing cookie for our
          partner Trybe, which helps credit the creator who sent you here.{' '}
          <Link href="/privacy#cookies" className="text-accent underline underline-offset-2">
            Privacy policy
          </Link>
        </p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button type="button" className="btn-ghost font-semibold text-ink" onClick={() => choose(false)}>
            Only necessary
          </button>
          <button type="button" className="btn-ghost font-semibold text-ink" onClick={() => choose(true)}>
            Accept
          </button>
        </div>
      </section>
    </>
  );
}

/** "Cookie settings": reopens the banner to change the choice. The website only. */
export function CookieSettingsLink({ className }: { className?: string }) {
  if (NATIVE_BUILD) return null;
  return (
    <button type="button" data-web-only="" className={className} onClick={openConsentSettings}>
      Cookie settings
    </button>
  );
}
