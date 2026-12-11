'use client';

import { Camera, Dumbbell, Smartphone, Sparkles, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { LandingFooter, PublicHeader } from '../../components/landing';
import { SignupForm } from '../../components/signup-form';
import { useAuth } from '../../lib/auth-context';
import { APP_STORE_URL, APP_WORDMARK, PLAY_STORE_URL } from '../../lib/brand';
import { isNativeApp } from '../../lib/native';
import { storeDevice, storeLinks, type StoreLink } from '../../lib/store-buttons';

/**
 * LP-287 (spec 062): the page creators link to, `https://lifeportal.one/join?trybe=<id>`.
 *
 * A few lines on what the app does, and creating an account as the first and main action. The
 * address keeps its query (`trybe=…`) until Trybe's pixel has read it: nothing here redirects,
 * and the cookie choice and the sign-up happen on this page. The link's code goes with the sign-up
 * from the address whatever the cookie choice (LP-341, `trybeUrlClick()`), and the visitor ID with
 * consent (`trybeVidForSignup()`), which is why there is no App Store link before it: an account made
 * in the app could not carry them. After sign-up (or already signed in) the page offers the app and the
 * web.
 *
 * LP-342: which store buttons show is decided after mount, from the user agent: the App Store on an
 * iPhone or iPad, Google Play on Android, both on a computer; each only once its link is set
 * (`APP_STORE_URL`, `PLAY_STORE_URL`), none in the native apps.
 */
const POINTS: { icon: LucideIcon; title: string; text: string }[] = [
  {
    icon: Camera,
    title: 'Food from a photo',
    text: 'Take a picture of your meal and log it in seconds, or scan a barcode.',
  },
  {
    icon: Dumbbell,
    title: 'Workouts from a plan',
    text: 'Follow a plan set by set, with your records and rest timer.',
  },
  {
    icon: Sparkles,
    title: 'An AI coach',
    text: 'Ask about your food and training, and get answers from your own data.',
  },
];

export function JoinView() {
  const { user, loading } = useAuth();
  // Read after mount: the device and whether this is the iPhone or Android app are known only in
  // the browser, and the server's render must match the first one in it.
  const [native, setNative] = useState(false);
  const [stores, setStores] = useState<StoreLink[]>([]);
  useEffect(() => {
    const inApp = isNativeApp();
    setNative(inApp);
    setStores(
      storeLinks({
        device: storeDevice(navigator.userAgent, navigator.maxTouchPoints ?? 0),
        native: inApp,
        appStoreUrl: APP_STORE_URL,
        playStoreUrl: PLAY_STORE_URL,
      }),
    );
  }, []);
  const offersApp = stores.length > 0;

  return (
    <div className="mx-auto flex min-h-screen max-w-5xl flex-col px-4 pt-[var(--top-chrome)]">
      <PublicHeader create={false} actions={!user} />
      {/* Phone: the headline, then the account, then what the app does. Desktop: the account beside. */}
      <main className="grid flex-1 content-start gap-6 pb-10 pt-4 desk:grid-cols-[minmax(0,1fr)_24rem] desk:gap-x-12 desk:pt-12">
        <section aria-labelledby="join-title" className="desk:col-start-1">
          <h1 id="join-title" className="text-[2rem] font-bold leading-[1.05] tracking-tight desk:text-5xl">
            Eat well, train well, with a coach in your pocket.
          </h1>
          <p className="mt-3 max-w-md text-base text-ink-muted">
            {APP_WORDMARK} keeps your food, your training and your progress in one place. Free to start;{' '}
            <span className="font-medium text-ink">Plus begins with a 7-day free trial.</span>
          </p>
        </section>

        <section aria-label={user ? 'Get started' : 'Create your account'} className="desk:col-start-2 desk:row-span-2 desk:row-start-1">
          {loading ? (
            <div className="card h-64 p-5" aria-busy="true" />
          ) : user ? (
            <div className="card space-y-4 p-5">
              <div>
                <h2 className="text-lg font-semibold tracking-tight">You&rsquo;re in, {user.name.split(' ')[0]}</h2>
                <p className="mt-1 text-sm text-ink-muted">
                  {offersApp ? 'Your account is ready. Use it in the app or right here on the web.' : 'Your account is ready.'}
                </p>
              </div>
              {stores.map((link) => (
                <a key={link.store} href={link.url} className="btn-primary w-full gap-2" rel="noopener">
                  <Smartphone size={18} aria-hidden /> {link.store === 'appStore' ? 'Get the iPhone app' : 'Get the Android app'}
                </a>
              ))}
              {/* A full page load, so nothing from this public page comes along into the app. */}
              <a href="/" className={offersApp ? 'btn-ghost w-full font-semibold text-ink' : 'btn-primary w-full'}>
                {native ? 'Continue' : 'Continue on the web'}
              </a>
            </div>
          ) : (
            <SignupForm
              heading="h2"
              title="Create your free account"
              intro={offersApp ? 'It takes a minute. Then use it in the app or right here on the web.' : 'It takes a minute, and you can start right here.'}
              to="/join"
              returnTo="/join"
            />
          )}
        </section>

        <ul aria-label={`What ${APP_WORDMARK} does`} className="space-y-3 desk:col-start-1">
          {POINTS.map((point) => (
            <li key={point.title} className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent-solid/15 text-accent">
                <point.icon size={18} aria-hidden />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold">{point.title}</span>
                <span className="block text-sm text-ink-muted">{point.text}</span>
              </span>
            </li>
          ))}
        </ul>
      </main>
      <LandingFooter />
    </div>
  );
}
