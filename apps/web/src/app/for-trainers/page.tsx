import type { Metadata } from 'next';
import Link from 'next/link';
import { BarChart3, BookOpen, Laptop, MessageCircle, Send, Store, Users, type LucideIcon } from 'lucide-react';
import { LandingFooter, PublicHeader } from '../../components/landing';
import { APP_WORDMARK } from '../../lib/brand';

export const metadata: Metadata = {
  title: `For trainers and coaches · ${APP_WORDMARK}`,
  description:
    'Give your coaching a home on the social network for healthy living: a page for your business, a library of plans and meal plans, and plans your clients copy in one tap from a chat.',
};

/**
 * LP-253 (owner, 2026-12-07; the marketing strategy's trainer channel): what a trainer or online
 * coach can do with LifePortal today, for coaches in any English-speaking country. Every line is
 * something the app does now (pages, spec 040; the library, spec 041; plans sent in a chat,
 * LP-249; insights and managers, spec 045): change this page when one of those changes. No prices
 * here (they live on /pricing, which the iPhone app hides), so the page can show in the apps too.
 */
const FEATURES: { icon: LucideIcon; title: string; text: string }[] = [
  {
    icon: Store,
    title: 'A page for your business',
    text: 'Your coaching gets its own page, separate from your personal account: a name, a photo, a bio and posts. Anyone can follow it.',
  },
  {
    icon: BookOpen,
    title: 'A library of your programs',
    text: 'Keep your training plans, meal plans, recipes, foods and exercises on the page, ready to post or send.',
  },
  {
    icon: Send,
    title: 'Send a plan in a chat',
    text: 'A plan you send arrives whole in the chat, every exercise and set in view. Your client copies it into their own plans in one tap.',
  },
  {
    icon: MessageCircle,
    title: 'Clients message your page',
    text: 'Anyone can write to your page. You answer as the page from your phone or computer, and its notifications reach you.',
  },
  {
    icon: Users,
    title: 'Coach as a team',
    text: 'Invite up to ten managers to run the page with you. Each one posts and answers as the page.',
  },
  {
    icon: BarChart3,
    title: 'See what lands',
    text: 'Page insights show how many people saw your public posts, so you know which advice is worth repeating.',
  },
];

const STEPS = [
  { title: 'Create a free account', text: 'Then create a page for your coaching. It takes a minute.' },
  { title: 'Fill your library', text: 'Add the plans, meal plans and recipes you already give your clients.' },
  { title: 'Share with your clients', text: 'Send a plan in a chat, or post it for everyone who follows your page.' },
];

const QUESTIONS = [
  {
    q: 'Does it cost anything?',
    a: 'No. An account, a page and everything above are free. Plus is an optional upgrade for the AI features, more pages and the verified mark after a check.',
  },
  {
    q: 'Do my clients pay?',
    a: 'No. Tracking food and training, copying your plans, posts and messages are free for them too.',
  },
  {
    q: 'Can I see what my clients eat and how they train?',
    a: 'Only what they choose to show you. Everything in LifePortal is private by default; a client who adds you as a friend decides which parts of their food and training you may see.',
  },
  {
    q: 'Does it work on a computer?',
    a: 'Yes. LifePortal runs in any browser, so you can build plans on a big screen, and it is an app on iPhone and Android for your clients.',
  },
];

export default function ForTrainersPage() {
  return (
    <div className="mx-auto max-w-5xl px-5 pt-[var(--top-chrome)]">
      <PublicHeader />

      <section className="relative pb-6 pt-8 text-center sm:pt-12">
        <div aria-hidden className="pointer-events-none absolute left-1/2 top-0 -z-10 h-56 w-[36rem] max-w-full -translate-x-1/2 rounded-full bg-accent-solid/15 blur-3xl" />
        <p className="mx-auto inline-flex rounded-full border border-border bg-surface-raised px-3 py-1 text-xs font-medium text-ink-muted">For trainers and coaches</p>
        <h1 className="mx-auto mt-4 max-w-3xl text-4xl font-bold leading-tight tracking-tight sm:text-5xl">Coach your clients where they already track.</h1>
        <p className="mx-auto mt-4 max-w-2xl text-base text-ink-muted">
          {APP_WORDMARK} is social media that makes you healthier. Your clients log what they eat and how they train; you give them the plans, and they follow them in the same app.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link href="/register" className="btn-primary px-5 py-2.5">
            Create a free account
          </Link>
          <Link href="/login" className="btn-ghost px-5 py-2.5">
            Sign in
          </Link>
        </div>
      </section>

      <section className="py-8" aria-labelledby="trainers-what">
        <h2 id="trainers-what" className="text-center text-2xl font-bold tracking-tight">
          What you can do
        </h2>
        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((feature) => (
            <li key={feature.title} className="card p-5">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent-solid/15 text-accent">
                <feature.icon size={20} aria-hidden />
              </span>
              <h3 className="mt-3 font-semibold">{feature.title}</h3>
              <p className="mt-1 text-sm leading-relaxed text-ink-muted">{feature.text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="mx-auto max-w-4xl py-8" aria-labelledby="trainers-how">
        <h2 id="trainers-how" className="text-center text-2xl font-bold tracking-tight">
          Start in three steps
        </h2>
        <ol className="mt-6 grid gap-4 sm:grid-cols-3">
          {STEPS.map((step, index) => (
            <li key={step.title} className="rounded-xl border border-border bg-surface-raised p-5">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent-solid text-sm font-semibold text-on-accent">{index + 1}</span>
              <h3 className="mt-3 font-semibold">{step.title}</h3>
              <p className="mt-1 text-sm leading-relaxed text-ink-muted">{step.text}</p>
            </li>
          ))}
        </ol>
        <p className="mt-4 flex items-center justify-center gap-2 text-center text-sm text-ink-muted">
          <Laptop size={16} aria-hidden /> Works in any browser on your computer, and as an app on your clients&rsquo; phones.
        </p>
      </section>

      <section className="mx-auto max-w-3xl py-8" aria-labelledby="trainers-questions">
        <h2 id="trainers-questions" className="text-center text-2xl font-bold tracking-tight">
          Questions
        </h2>
        <div className="mt-6 divide-y divide-border rounded-xl border border-border bg-surface-raised">
          {QUESTIONS.map((item) => (
            <details key={item.q} className="group px-5 py-4">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium [&::-webkit-details-marker]:hidden">
                {item.q}
                <span aria-hidden className="shrink-0 text-xl leading-none text-ink-faint transition group-open:rotate-45">
                  +
                </span>
              </summary>
              <p className="mt-2 text-sm leading-relaxed text-ink-muted">{item.a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-3xl py-10 text-center">
        <h2 className="text-2xl font-bold tracking-tight">Bring your coaching here</h2>
        <p className="mt-2 text-sm text-ink-muted">Free for you and your clients.</p>
        <div className="mt-5 flex flex-wrap justify-center gap-3">
          <Link href="/register" className="btn-primary px-5 py-2.5">
            Create a free account
          </Link>
        </div>
      </section>

      <LandingFooter />
    </div>
  );
}
