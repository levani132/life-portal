'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  BadgeCheck,
  Camera,
  Flag,
  MessageCircle,
  ScanLine,
  Sparkles,
} from 'lucide-react';
import type { AiUsageMe } from '@life-portal/shared-types';
import {
  payingInStore,
  storeName,
  storeShortName,
  subscriptionPrice,
  usePlusCheckout,
} from '../lib/plus-checkout';
import { AI_CHAT_PATH } from './ai-chat';
import { Spinner } from './ui';

const longDate = (day: string) =>
  new Date(`${day}T12:00:00`).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'long',
  });

/** How long to wait for the provider's word before saying it is slow, in milliseconds. */
const SLOW_AFTER = 45_000;

/**
 * Back from the checkout (owner, 2026-12-01; LP-88): instead of the usage page, a short welcome
 * that says what Plus now gives, with this person's own allowance, and then leads home. It only
 * reports: Plus is turned on by the provider's webhook, so this waits for the server to say so.
 */
export function PlusWelcome({ usage }: { usage: AiUsageMe }) {
  const router = useRouter();
  const { billing } = usePlusCheckout({ poll: true });
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), SLOW_AFTER);
    return () => window.clearTimeout(timer);
  }, []);

  // LP-71: bought in the app, the store's subscription is the one that just started.
  const inStore = payingInStore(billing);
  const subscription = inStore ?? billing?.subscription;
  const on =
    usage.tier === 'plus' &&
    !!subscription &&
    ['active', 'trialing'].includes(subscription.status);
  if (!on) {
    return (
      <div className="mx-auto max-w-xl space-y-4 py-10 text-center">
        <Spinner />
        <p className="font-semibold">Confirming your payment…</p>
        <p className="text-sm text-ink-muted">
          {slow
            ? 'This is taking longer than usual. Plus turns on by itself as soon as the payment is confirmed; you do not need to stay on this page.'
            : 'This usually takes a few seconds.'}
        </p>
        {slow && (
          <Link href="/" className="btn">
            Go to Home
          </Link>
        )}
      </div>
    );
  }

  const trial = subscription.status === 'trialing';
  const price = inStore || !billing ? undefined : subscriptionPrice(billing);
  const perks = [
    {
      icon: Camera,
      title: 'A photo for every meal',
      text: `Photograph a plate and the AI lists what is on it. ${usage.photos.limit === null ? 'No monthly or daily limit.' : `Up to ${usage.photos.limit} photos a month.`}`,
      href: '/log',
      action: 'Photograph a meal',
    },
    {
      icon: MessageCircle,
      title: 'The AI coach, every day',
      text: 'It knows your day and your targets, and remembers what matters to you.',
      href: AI_CHAT_PATH,
      action: 'Ask the coach',
    },
    {
      icon: ScanLine,
      title: 'Labels and photos in chat',
      text: 'Read a nutrition label from a photo, or send the coach a picture, from the same allowance.',
    },
    {
      icon: Flag,
      title: 'More pages',
      text: 'Create up to 10 pages of your own, instead of 3.',
    },
    {
      icon: BadgeCheck,
      title: 'The verified mark',
      text: 'Show people this account is really you. We check each request by hand.',
      href: '/settings/verification',
      action: 'Ask to be verified',
    },
  ];
  return (
    <div className="mx-auto max-w-xl space-y-5 py-4">
      <div className="space-y-2 text-center">
        <Sparkles size={36} className="mx-auto text-accent" aria-hidden />
        <h1 className="text-2xl font-semibold">
          {trial ? 'Your free week of Plus has started' : 'Welcome to Plus'}
        </h1>
        <p className="text-sm text-ink-muted">
          {trial && subscription.until
            ? inStore
              ? `Free until ${longDate(subscription.until)}. Then it renews, unless you cancel before that day in your ${storeShortName(inStore.store)} subscriptions.`
              : `Free until ${longDate(subscription.until)}. Then ${price ?? 'billed'}, unless you cancel before that day in Menu → AI this month.`
            : subscription.until
              ? `Thank you. Plus is on, and renews on ${longDate(subscription.until)}.`
              : 'Thank you. Plus is on.'}
        </p>
      </div>
      <ul className="space-y-3">
        {perks.map((perk) => (
          <li key={perk.title} className="card flex items-start gap-3 p-4">
            <perk.icon
              size={22}
              className="mt-0.5 shrink-0 text-accent"
              aria-hidden
            />
            <div className="space-y-1">
              <p className="font-semibold">{perk.title}</p>
              <p className="text-sm text-ink-muted">{perk.text}</p>
              {perk.href && (
                <Link
                  href={perk.href}
                  className="text-sm text-accent underline"
                >
                  {perk.action}
                </Link>
              )}
            </div>
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="btn-primary w-full"
        onClick={() => router.replace('/')}
      >
        Go to Home
      </button>
      <p className="text-center text-[11px] text-ink-faint">
        Your allowance and your subscription are in Menu → AI this month.
      </p>
    </div>
  );
}
