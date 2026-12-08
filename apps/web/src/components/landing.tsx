import Link from 'next/link';
import { Camera, Dumbbell, Flame, Heart, Lock, MessageCircle, ScanBarcode, Trophy } from 'lucide-react';
import { LEGAL_OPERATOR, SUPPORT_EMAIL } from '../lib/brand';
import { Wordmark } from './wordmark';
import { CookieSettingsLink } from './consent-banner';

/**
 * What a signed-out visitor sees beside the sign-in form (owner, 2026-12-01; LP-95, rebuilt in
 * LP-96): what the app is, on one screen. It is also what a payment provider's reviewer and a
 * search engine see, so it says plainly what the product does. No prices here: they live on
 * `/pricing`, in one place. The picture is drawn from the app's own pieces (a day's rings, a
 * meal, a set, a post) with the theme's colours, so it follows light, dark and any theme. The
 * owner chose this over a plain, text-only version (2026-12-01); the name on the post is a
 * common, neutral one on purpose.
 */

/** One ring of the day, as the Food screen draws them. Decorative: the numbers are an example. */
function Ring({ share, role, label, value }: { share: number; role: string; label: string; value: string }) {
  const around = 2 * Math.PI * 15;
  return (
    <div className="flex flex-col items-center gap-1">
      <svg viewBox="0 0 36 36" className="h-11 w-11 -rotate-90">
        <circle cx="18" cy="18" r="15" fill="none" strokeWidth="4" stroke="rgb(var(--ink) / 0.1)" />
        <circle cx="18" cy="18" r="15" fill="none" strokeWidth="4" strokeLinecap="round" stroke={`rgb(var(--${role}))`} strokeDasharray={`${around * share} ${around}`} />
      </svg>
      <span className="text-[11px] font-semibold leading-none">{value}</span>
      <span className="text-[10px] leading-none text-ink-faint">{label}</span>
    </div>
  );
}

const shadow = 'shadow-[0_18px_40px_-18px_rgb(var(--ink)/0.35)]';

/** The app in four cards, overlapping like things on a desk. Hidden from assistive tech: the headline and the list say it in words. */
function Collage() {
  return (
    <div aria-hidden className="relative mx-auto hidden h-[300px] w-full max-w-[520px] select-none lg:block">
      <div className="absolute -left-6 top-6 h-48 w-48 rounded-full bg-accent-solid/20 blur-3xl" />
      <div className="absolute bottom-0 right-0 h-40 w-40 rounded-full bg-special-solid/20 blur-3xl" />

      <div className={`card absolute left-0 top-2 w-[250px] -rotate-3 p-4 ${shadow}`}>
        <div className="flex items-baseline justify-between">
          <span className="text-xs font-semibold text-ink-muted">Today</span>
          <span className="text-[11px] text-ink-faint">620 kcal left</span>
        </div>
        <div className="mt-3 grid grid-cols-4 gap-1">
          <Ring share={0.72} role="macro-kcal" label="kcal" value="1,580" />
          <Ring share={0.84} role="macro-protein" label="protein" value="126 g" />
          <Ring share={0.58} role="macro-carbs" label="carbs" value="148 g" />
          <Ring share={0.66} role="macro-fat" label="fat" value="52 g" />
        </div>
      </div>

      <div className={`card absolute right-0 top-0 w-[240px] rotate-2 p-3 ${shadow}`}>
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-solid/15 text-accent">
            <Camera size={18} />
          </span>
          <div>
            <p className="text-sm font-semibold leading-tight">Chicken rice bowl</p>
            <p className="text-xs text-ink-muted">540 kcal · 42 g protein</p>
          </div>
        </div>
        <p className="mt-2 inline-flex items-center gap-1 rounded-full bg-success-solid/15 px-2 py-0.5 text-[11px] font-medium text-success">
          <ScanBarcode size={12} /> Read from your photo
        </p>
      </div>

      <div className={`card absolute bottom-3 left-10 w-[230px] rotate-1 p-3 ${shadow}`}>
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-train-push-solid/15 text-train-push">
            <Dumbbell size={18} />
          </span>
          <div>
            <p className="text-sm font-semibold leading-tight">Bench press</p>
            <p className="text-xs text-ink-muted">80 kg × 5 · set 3 of 4</p>
          </div>
        </div>
        <p className="mt-2 inline-flex items-center gap-1 rounded-full bg-warning-solid/15 px-2 py-0.5 text-[11px] font-medium text-warning">
          <Trophy size={12} /> New record
        </p>
      </div>

      <div className={`card absolute bottom-0 right-4 w-[220px] -rotate-2 p-3 ${shadow}`}>
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-special-solid/20 text-xs font-bold text-special">A</span>
          <div>
            <p className="text-xs font-semibold leading-tight">Alex</p>
            <p className="text-[11px] text-ink-faint">shared a workout</p>
          </div>
        </div>
        <div className="mt-2 flex items-center gap-3 text-[11px] text-ink-muted">
          <span className="inline-flex items-center gap-1 text-danger">
            <Heart size={12} fill="currentColor" /> 24
          </span>
          <span className="inline-flex items-center gap-1">
            <MessageCircle size={12} /> 6
          </span>
          <span className="inline-flex items-center gap-1">
            <Flame size={12} /> 7-day streak
          </span>
        </div>
      </div>
    </div>
  );
}

const POINTS = [
  { icon: Camera, text: 'Log food by barcode or photo' },
  { icon: Dumbbell, text: 'Track workouts and records' },
  { icon: Heart, text: 'Share with friends, follow pages' },
  { icon: Lock, text: 'Private until you share' },
];

export function LandingIntro() {
  return (
    <section aria-label="About LifePortal" className="min-w-0">
      <h1 className="text-[2rem] font-bold leading-[1.05] tracking-tight sm:text-5xl lg:text-[3.4rem]">
        Eat, train and share,
        <br />
        all in one place.
      </h1>
      <p className="mt-2 max-w-md text-sm text-ink-muted sm:mt-4 sm:text-base">
        LifePortal keeps your food, your training and your progress together, and lets you show friends the parts you choose.
      </p>
      {/* The collage shows on wide screens only; on a phone its margin alone made the sign-in page
          a few points taller than an iPhone Pro Max's screen (LP-108). */}
      <div className="mt-8 hidden lg:block">
        <Collage />
      </div>
      <ul className="mt-6 hidden flex-wrap gap-2 sm:flex">
        {POINTS.map((point) => (
          <li key={point.text} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-raised px-3 py-1.5 text-xs text-ink-muted">
            <point.icon size={14} className="shrink-0 text-accent" aria-hidden />
            {point.text}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The bar across the top of the public pages: the name, and the way in. `create: false` where the
 * page is itself the sign-up (`/join`); `actions: false` for someone already signed in there.
 */
export function PublicHeader({ signIn = true, create = true, actions = true }: { signIn?: boolean; create?: boolean; actions?: boolean }) {
  return (
    <header className="flex items-center justify-between gap-4 py-3 sm:py-4">
      <Link href="/login" className="text-xl" aria-label="LifePortal">
        <Wordmark />
      </Link>
      {actions && (
        <nav aria-label="Main" className="flex items-center gap-2 text-sm">
          <Link href="/pricing" className={`whitespace-nowrap rounded-lg px-3 py-2 font-medium text-ink-muted hover:text-ink ${signIn ? 'hidden sm:block' : ''}`}>
            Pricing
          </Link>
          {signIn && (
            <Link href="/login" className="btn-ghost whitespace-nowrap">
              Sign in
            </Link>
          )}
          {create && (
            <Link href="/register" className="btn-primary whitespace-nowrap">
              Create account
            </Link>
          )}
        </nav>
      )}
    </header>
  );
}

const LINKS = [
  { href: '/pricing', label: 'Pricing' },
  { href: '/for-trainers', label: 'For trainers' },
  { href: '/creators', label: 'Creators' },
  { href: '/terms', label: 'Terms' },
  { href: '/privacy', label: 'Privacy' },
  { href: '/rules', label: 'Community rules' },
  { href: '/refunds', label: 'Refunds' },
  { href: '/delete-account', label: 'Delete your account' },
  { href: '/support', label: 'Support' },
];

/** The public pages and the way to reach us, one tap from the first screen. */
export function LandingFooter() {
  return (
    <footer className="border-t border-border py-3 text-xs text-ink-faint sm:py-4">
      <nav aria-label="About" className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {LINKS.map((link) => (
          <Link key={link.href} href={link.href} className="hover:text-ink hover:underline">
            {link.label}
          </Link>
        ))}
        <CookieSettingsLink className="hover:text-ink hover:underline" />
        <a href={`mailto:${SUPPORT_EMAIL}`} className="hover:text-ink hover:underline">
          Contact: {SUPPORT_EMAIL}
        </a>
        <span className="sm:ml-auto">{LEGAL_OPERATOR}</span>
      </nav>
    </footer>
  );
}
