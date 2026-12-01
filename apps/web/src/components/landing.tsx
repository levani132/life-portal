import Link from 'next/link';
import { Camera, Dumbbell, Lock, Users } from 'lucide-react';
import { LEGAL_OPERATOR, SUPPORT_EMAIL } from '../lib/brand';
import { Wordmark } from './wordmark';

/**
 * What a signed-out visitor reads beside the sign-in form (owner, 2026-12-01; LP-95): what the
 * app is, in one screen, with the way to the prices. It is also what a payment provider's
 * reviewer and a search engine see, so it says plainly what is sold. No prices here: they live
 * on `/pricing`, in one place.
 */
const POINTS = [
  { icon: Camera, title: 'Food without the typing', text: 'Scan a barcode or photograph your plate, and see your calories and macros for the day.' },
  { icon: Dumbbell, title: 'Training that remembers', text: 'Log workouts from your own plans, with your last weights and your records beside you.' },
  { icon: Users, title: 'Share what you choose', text: 'Post a meal or a workout, follow pages, and message friends.' },
  { icon: Lock, title: 'Private by default', text: 'What you log is yours alone until you decide to show it.' },
];

export function LandingIntro() {
  return (
    <section aria-label="About LifePortal">
      <p className="text-2xl">
        <Wordmark />
      </p>
      <h1 className="mt-4 text-3xl font-bold leading-tight tracking-tight sm:text-4xl">
        Track what you eat and how you train. <span className="text-accent">Share what you want.</span>
      </h1>
      <ul className="mt-6 hidden gap-x-6 gap-y-4 sm:grid sm:grid-cols-2">
        {POINTS.map((point) => (
          <li key={point.title} className="flex items-start gap-3">
            <point.icon size={20} className="mt-0.5 shrink-0 text-accent" aria-hidden />
            <div>
              <p className="text-sm font-semibold">{point.title}</p>
              <p className="text-sm text-ink-muted">{point.text}</p>
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-6 text-sm text-ink-muted">
        Free to use. Plus adds more of the AI, for one monthly or yearly price:{' '}
        <Link href="/pricing" className="text-accent hover:underline">
          see pricing
        </Link>
        .
      </p>
    </section>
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
