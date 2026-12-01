import Link from 'next/link';
import { LEGAL_OPERATOR, SUPPORT_EMAIL } from '../lib/brand';
import { Wordmark } from './wordmark';

/**
 * What a signed-out visitor reads beside the sign-in form (owner, 2026-12-01; LP-95). Plain on
 * purpose (LP-97): a sentence that says what the app is and three things it does, set in the
 * app's own type with no decoration. It is also what a payment provider's reviewer and a search
 * engine see. No prices here: they live on `/pricing`. Real screenshots belong here when there
 * are some; an illustration of the app is not a substitute for it.
 */
const POINTS = [
  { title: 'Food', text: 'Scan a barcode or photograph the plate. Your calories and macros add up through the day.' },
  { title: 'Training', text: 'Log sets from your own plans, with last time\u2019s weights and your records beside you.' },
  { title: 'People', text: 'Post a meal or a workout, follow pages, message friends. Nothing is shown until you choose to show it.' },
];

export function LandingIntro() {
  return (
    <section aria-label="About LifePortal" className="min-w-0 max-w-xl">
      <h1 className="text-4xl font-bold leading-[1.08] tracking-tight sm:text-5xl">What you eat, how you train, and who you share it with.</h1>
      <p className="mt-5 text-base leading-relaxed text-ink-muted">
        LifePortal is a food diary, a training log and a small social network in one app. It is free; an optional subscription adds more of the AI.
      </p>
      <dl className="mt-8 hidden border-t border-border sm:block">
        {POINTS.map((point) => (
          <div key={point.title} className="grid grid-cols-[6rem_1fr] gap-4 border-b border-border py-3 text-sm">
            <dt className="font-semibold">{point.title}</dt>
            <dd className="text-ink-muted">{point.text}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** The bar across the top of the public pages: the name, and the way in. */
export function PublicHeader({ signIn = true }: { signIn?: boolean }) {
  return (
    <header className="flex items-center justify-between gap-4 py-4">
      <Link href="/login" className="text-xl" aria-label="LifePortal">
        <Wordmark />
      </Link>
      <nav aria-label="Main" className="flex items-center gap-2 text-sm">
        <Link href="/pricing" className={`whitespace-nowrap rounded-lg px-3 py-2 font-medium text-ink-muted hover:text-ink ${signIn ? 'hidden sm:block' : ''}`}>
          Pricing
        </Link>
        {signIn && (
          <Link href="/login" className="btn-ghost whitespace-nowrap">
            Sign in
          </Link>
        )}
        <Link href="/register" className="btn-primary whitespace-nowrap">
          Create account
        </Link>
      </nav>
    </header>
  );
}

const LINKS = [
  { href: '/pricing', label: 'Pricing' },
  { href: '/terms', label: 'Terms' },
  { href: '/privacy', label: 'Privacy' },
  { href: '/rules', label: 'Community rules' },
  { href: '/refunds', label: 'Refunds' },
];

/** The public pages and the way to reach us, one tap from the first screen. */
export function LandingFooter() {
  return (
    <footer className="border-t border-border py-4 text-xs text-ink-faint">
      <nav aria-label="About" className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {LINKS.map((link) => (
          <Link key={link.href} href={link.href} className="hover:text-ink hover:underline">
            {link.label}
          </Link>
        ))}
        <a href={`mailto:${SUPPORT_EMAIL}`} className="hover:text-ink hover:underline">
          Contact: {SUPPORT_EMAIL}
        </a>
        <span className="sm:ml-auto">{LEGAL_OPERATOR}</span>
      </nav>
    </footer>
  );
}
