'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { AiCredits, BillingCheckout, BillingCurrency, BillingStatus, CreditPack } from '@life-portal/shared-types';
import { api } from '../lib/api';
import { useSignedInUser } from '../lib/auth-context';
import { revalidate, useApi } from '../lib/hooks';
import { todayLocal } from '../lib/local-day';
import { nativePlatform } from '../lib/native';
import { openPaddleCheckout } from '../lib/paddle';
import { money } from '../lib/plus-checkout';
import { storeBuyCredits, storeCreditProducts, storeKey, type StoreCreditProduct } from '../lib/store-purchases';
import { Modal, Spinner } from './ui';

const longDate = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });

/**
 * Spec 058: the coach's credits as one bar: this month's part, then the bought part, with how many
 * are left; a thin line for the assistant coach's own allowance. Never tokens, money spent or
 * model names. `compact` is the version in the coach's header menu.
 */
export function CreditsSummary({ credits, compact = false }: { credits: AiCredits; compact?: boolean }) {
  const total = Math.max(1, credits.monthGrant + credits.boughtLeft);
  const monthPart = (credits.monthLeft / total) * 100;
  const boughtPart = (credits.boughtLeft / total) * 100;
  const reservePercent = Math.round(Math.min(1, credits.reserve.usedShare) * 100);
  // LP-299: Free has no monthly credits. With none bought either, a "0 of 0" meter read as if
  // credits were coming on the 1st, so it says where they come from instead.
  const noCredits = credits.monthGrant === 0 && credits.boughtLeft === 0;
  return (
    <div className={compact ? 'space-y-2' : 'space-y-3'}>
      <div className="flex items-baseline justify-between gap-2">
        {compact ? <span className="text-sm font-semibold">Coach credits</span> : <h2 className="font-semibold">Coach credits</h2>}
        {!noCredits && (
          <span className="tabular text-sm text-ink-muted">
            <strong className="text-ink">{credits.left}</strong> left
          </span>
        )}
      </div>
      {noCredits ? (
        <p className="text-sm text-ink-muted">Coach credits come with Plus. Until then, the assistant coach answers from its own monthly allowance.</p>
      ) : (
        <>
          <div className={clsx('flex overflow-hidden rounded-full bg-ink/10', compact ? 'h-2' : 'h-3')} role="progressbar" aria-label="Coach credits left" aria-valuenow={credits.left} aria-valuemin={0} aria-valuemax={total}>
            <div className="h-full bg-accent-solid" style={{ width: `${monthPart}%` }} />
            <div className="h-full bg-accent-solid/40" style={{ width: `${boughtPart}%` }} />
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted">
            {credits.monthGrant > 0 && (
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 shrink-0 rounded-full bg-accent-solid" aria-hidden />
                This month: {credits.monthLeft} of {credits.monthGrant}, new on {longDate(credits.resetsOn)}
              </span>
            )}
            {credits.boughtLeft > 0 && (
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 shrink-0 rounded-full bg-accent-solid/40" aria-hidden />
                Bought: {credits.boughtLeft}
                {credits.nextExpiry && !compact ? ` (${credits.nextExpiry.credits} good until ${new Date(`${credits.nextExpiry.on}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })})` : ''}
              </span>
            )}
          </div>
          {!compact && <p className="text-xs text-ink-faint">Both coaches use credits; the head coach’s longer answers use more. When they run out, the assistant coach keeps answering from its own allowance.</p>}
        </>
      )}
      <div>
        <div className="flex justify-between text-xs">
          <span className="text-ink-muted">Assistant coach’s own allowance</span>
          <span className="tabular text-ink-muted">{reservePercent}% used</span>
        </div>
        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-ink/10" role="progressbar" aria-label="Assistant coach’s allowance used" aria-valuenow={reservePercent} aria-valuemin={0} aria-valuemax={100}>
          <div className={clsx('h-full rounded-full', reservePercent >= 90 ? 'bg-warning-solid' : 'bg-ink/40')} style={{ width: `${reservePercent}%` }} />
        </div>
      </div>
    </div>
  );
}

/** Menu → AI this month: the credits in a card, with "Get more credits" on Plus. */
export function CreditsCard({ credits }: { credits: AiCredits }) {
  const [buying, setBuying] = useState(false);
  return (
    <section className="card space-y-3 p-5" aria-label="Coach credits">
      <CreditsSummary credits={credits} />
      {credits.canBuy && <BuyCreditsButton onOpen={() => setBuying(true)} />}
      <CreditsSheet open={buying} onClose={() => setBuying(false)} />
    </section>
  );
}

/** "Get more credits", except in the Android app, which sells nothing and must not point elsewhere. */
export function BuyCreditsButton({ onOpen, className }: { onOpen: () => void; className?: string }) {
  if (nativePlatform() === 'android') return null;
  return (
    <button type="button" className={clsx('btn-primary', className)} onClick={onOpen}>
      Get more credits
    </button>
  );
}

function guessCurrency(): BillingCurrency {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
  return zone.startsWith('Europe/') ? 'eur' : 'usd';
}

/**
 * Spec 058: buying a top-up. On the web through Paddle (with the EU withdrawal consent, since the
 * credits are supplied at once); in the iPhone app through the App Store at its own price. The
 * credits arrive when the provider tells the server, never from here.
 */
export function CreditsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const billing = useApi<BillingStatus>(open ? '/billing' : null);
  const userId = useSignedInUser()?.id;
  const ios = nativePlatform() === 'ios';
  const key = storeKey(billing.data);
  const [currency, setCurrency] = useState<BillingCurrency>(guessCurrency);
  const [consent, setConsent] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [products, setProducts] = useState<StoreCreditProduct[] | null>(null);
  const packs = billing.data?.creditPacks ?? [];

  useEffect(() => {
    if (!open) {
      setDone(false);
      setError(null);
      setConsent(false);
    }
  }, [open]);
  useEffect(() => {
    if (!open || !ios || !key || !userId || products) return;
    storeCreditProducts(
      key,
      userId,
      packs.map((pack) => pack.appleProductId).filter((id): id is string => !!id),
    )
      .then(setProducts)
      .catch(() => setProducts([]));
  }, [open, ios, key, userId, packs.length, products]);

  const arrived = () => {
    setDone(true);
    // The provider's word reaches the server within seconds: read again a few times.
    for (const wait of [1500, 4000, 9000]) setTimeout(() => void revalidate('/ai/'), wait);
  };
  const buyOnWeb = (pack: CreditPack) => {
    if (!billing.data?.paddle) return setError('Buying credits is not open yet.');
    setPending(pack.id);
    setError(null);
    api
      .post<BillingCheckout>(`/billing/credits/checkout?today=${todayLocal()}`, { pack: pack.id, currency })
      .then(async (answer) => {
        if (!('transactionId' in answer)) throw new Error('Payments are not set up.');
        let completed = false;
        await openPaddleCheckout({
          clientToken: billing.data!.paddle!.clientToken,
          sandbox: billing.data!.paddle!.sandbox,
          ...(billing.data!.paddle!.customerId ? { customerId: billing.data!.paddle!.customerId } : {}),
          transactionId: answer.transactionId,
          onEvent: (name) => {
            if (name === 'checkout.completed') completed = true;
            if (name !== 'checkout.closed') return;
            setPending(null);
            if (completed) arrived();
          },
        });
      })
      .catch((caught: unknown) => {
        setError(caught instanceof Error ? caught.message : 'That did not work. Try again.');
        setPending(null);
      });
  };
  const buyInStore = (pack: CreditPack, product: StoreCreditProduct) => {
    if (!key || !userId) return;
    setPending(pack.id);
    setError(null);
    storeBuyCredits(key, userId, product)
      .then((bought) => bought && arrived())
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'The App Store did not take that. Try again.'))
      .finally(() => setPending(null));
  };

  const rows = packs
    .map((pack) => {
      if (ios) {
        const product = products?.find((each) => each.productId === pack.appleProductId);
        return product ? { pack, price: product.priceString, buy: () => buyInStore(pack, product) } : null;
      }
      return { pack, price: money(pack.priceCents[currency], currency), buy: () => buyOnWeb(pack) };
    })
    .filter((row): row is { pack: CreditPack; price: string; buy: () => void } => !!row);
  const loading = !billing.data || (ios && !!key && products === null);
  const webNeedsConsent = !ios && !consent;

  return (
    <Modal open={open} onClose={onClose} title="Get more credits">
      {done ? (
        <div className="space-y-2 text-sm">
          <p className="font-medium">Thank you! Your credits are on their way.</p>
          <p className="text-ink-muted">They usually show within a minute. The head coach can answer again as soon as they do.</p>
          <button type="button" className="btn-primary w-full" onClick={onClose}>
            Done
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-ink-muted">Bought credits keep the head coach answering after this month’s run out. They are used after the month’s credits and last 12 months.</p>
          {loading ? (
            <Spinner />
          ) : rows.length === 0 ? (
            <p className="text-sm text-ink-muted">Credits cannot be bought here just now.</p>
          ) : (
            <>
              {!ios && (
                <div className="flex gap-1.5" role="radiogroup" aria-label="Currency">
                  {(['usd', 'eur'] as const).map((each) => (
                    <button key={each} type="button" role="radio" aria-checked={currency === each} onClick={() => setCurrency(each)} className={clsx('rounded-full border px-3 py-1 text-sm', currency === each ? 'border-accent-solid bg-accent-solid/15 text-accent' : 'border-border text-ink-muted')}>
                      {each.toUpperCase()}
                    </button>
                  ))}
                </div>
              )}
              <div className="space-y-2">
                {rows.map(({ pack, price, buy }) => (
                  <button
                    key={pack.id}
                    type="button"
                    disabled={!!pending || webNeedsConsent}
                    onClick={buy}
                    className="flex w-full items-center justify-between gap-3 rounded-2xl border border-border px-4 py-3 text-left disabled:opacity-60"
                  >
                    <span>
                      <span className="block font-semibold">{pack.credits} credits</span>
                      <span className="block text-xs text-ink-muted">Good for 12 months</span>
                    </span>
                    <span className="tabular shrink-0 font-semibold">{pending === pack.id ? 'Opening…' : price}</span>
                  </button>
                ))}
              </div>
              {!ios && (
                <label className="flex items-start gap-2 text-xs text-ink-muted">
                  <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-accent-solid" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
                  <span>I want the credits straight away, and I understand that I lose my 14-day right of withdrawal once they are added to my account.</span>
                </label>
              )}
              <p className="text-[11px] text-ink-faint">
                Credits are only for the AI coach, have no cash value and cannot be transferred.{' '}
                <Link href="/terms#credits" className="underline">
                  Terms
                </Link>
              </p>
            </>
          )}
          {error && <p className="text-sm text-danger">{error}</p>}
        </div>
      )}
    </Modal>
  );
}
